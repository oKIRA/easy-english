import { FieldValue } from 'firebase-admin/firestore';
import { AgendaError } from './scheduling.js';

/** A nota é calculada aqui para que o aluno não possa escolher a própria nota. */
export async function submitAssessment(db, { studentId, assessmentId, answers }) {
  // O gabarito fica à parte porque o aluno consegue ler a avaliação.
  const [assessmentSnap, studentSnap, keySnap] = await Promise.all([
    db.doc(`assessments/${assessmentId}`).get(), db.doc(`users/${studentId}`).get(),
    db.doc(`assessmentKeys/${assessmentId}`).get(),
  ]);
  const assessment = assessmentSnap.data();
  if (assessment?.status !== 'published' || studentSnap.data()?.activeTeacherId !== assessment.teacherId) {
    throw new AgendaError('permission-denied', 'Esta atividade não está disponível para você.');
  }
  const questions = assessment.questions || [];
  const given = Object.fromEntries(questions.map((q) => [q.id, answers?.[q.id]]));
  if (!questions.length || Object.values(given).some((a) => typeof a !== 'string' || !a || a.length > 5000)) {
    throw new AgendaError('invalid-argument', 'Responda todas as perguntas antes de enviar.');
  }
  const needsTeacher = questions.some((q) => q.type === 'open_text');
  const key = keySnap.data()?.answers || {};
  const score = questions.reduce((sum, q) => sum + (key[q.id] && given[q.id] === key[q.id] ? q.points : 0), 0);
  const id = `res-${studentId}-${assessmentId}`;
  const now = new Date().toISOString();
  const result = {
    id, assessmentId, studentId, teacherId: assessment.teacherId, score, maxScore: assessment.maxScore, answers: given,
    feedback: '',
    status: needsTeacher ? 'submitted' : 'graded',
    gradedBy: null,
    gradedAt: needsTeacher ? null : now,
  };
  const stamp = FieldValue.serverTimestamp();
  await db.doc(`assessmentResults/${id}`).set({ ...result, createdAt: stamp, updatedAt: stamp });
  await db.collection('auditLogs').add({
    actorId: studentId, actorName: studentSnap.data().name || 'Aluno', action: 'SUBMIT_ASSESSMENT',
    entityType: 'assessmentResults', entityId: id, metadata: { score, maxScore: assessment.maxScore }, createdAt: now,
  });
  return { ...result, createdAt: now, updatedAt: now };
}
