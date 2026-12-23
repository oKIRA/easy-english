import { FieldValue } from 'firebase-admin/firestore';

const ANNOUNCE_EVERY = 30 * 60000;
const published = (before, after) => after?.status === 'published' && before?.status !== 'published';
const time = (value) => value?.toMillis?.() ?? value ?? null;

/**
 * Decide se uma gravação merece e-mail. to: 'student' | 'students' (todos do professor) | 'teacher' | 'both'.
 * Os textos recebem { teacher, student } com os nomes.
 */
export function describeEvent(collection, before, after) {
  const data = after || before;
  const title = data.title ? `“${data.title}”` : '';
  const created = !before && after;
  switch (collection) {
    case 'courses':
      return published(before, after) ? { to: 'students', subject: 'Novo curso disponível', text: (n) => `${n.teacher} publicou o curso ${title}.` } : null;
    case 'lessons':
      return published(before, after)
        ? { to: 'students', needsPublishedCourse: true, subject: 'Nova aula disponível', text: (n) => `${n.teacher} publicou a aula ${title}.` } : null;
    case 'learningAssets':
      return published(before, after) ? { to: 'students', subject: 'Novo material disponível', text: (n) => `${n.teacher} publicou o material ${title}.` } : null;
    case 'assessments':
      return published(before, after) ? { to: 'students', subject: 'Nova atividade para fazer', text: (n) => `${n.teacher} publicou a atividade ${title}.` } : null;
    case 'studentMaterials':
      return created ? { to: 'student', subject: 'Novo material para você', text: (n) => `${n.teacher} enviou o material ${title} para você.` } : null;
    case 'studentFeedback':
      return created ? { to: 'student', subject: 'Nova devolutiva do seu professor', text: (n) => `${n.teacher} escreveu uma devolutiva para você.` } : null;
    case 'studentQuestions':
      if (created) return { to: 'teacher', subject: 'Nova pergunta de aluno', text: (n) => `${n.student} fez uma pergunta sobre ${title || 'as aulas'}. Responda no menu Perguntas dos alunos.` };
      return before && after?.status === 'answered' && before.status !== 'answered'
        ? { to: 'student', subject: 'Seu professor respondeu', text: (n) => `${n.teacher} respondeu sua pergunta. Veja no menu Materiais e perguntas.` } : null;
    case 'studentDashboards':
      return after ? { to: 'student', oncePerWindow: true, subject: 'Seu dashboard foi atualizado', text: (n) => `${n.teacher} atualizou seu dashboard de estudos.` } : null;
    case 'studentProgress':
      return after && Object.keys(after.done || {}).some((key) => !before?.done?.[key])
        ? { to: 'teacher', oncePerWindow: true, subject: 'Aluno concluiu aulas', text: (n) => `${n.student} marcou aulas ou tarefas como feitas.` } : null;
    case 'assessmentResults':
      if (!after) return null;
      // submitQuiz renova createdAt a cada envio; a correção do professor não mexe nele.
      if (!before || time(before.createdAt) !== time(after.createdAt)) {
        return { to: 'teacher', subject: 'Atividade respondida', text: (n) => `${n.student} respondeu uma atividade. Nota: ${after.score} de ${after.maxScore ?? 100}.` };
      }
      return after.status === 'graded' && before.gradedAt !== after.gradedAt
        ? { to: 'student', subject: 'Sua atividade foi corrigida', text: (n) => `${n.teacher} corrigiu sua atividade. Nota: ${after.score} de ${after.maxScore ?? 100}.` } : null;
    case 'availabilitySlots':
      return after?.status === 'available' && (!before || before.status === 'blocked') && new Date(after.startAt) > new Date()
        ? { to: 'students', oncePerWindow: true, subject: 'Novos horários de aula', text: (n) => `${n.teacher} abriu novos horários na agenda. Reserve o seu.` } : null;
    case 'teacherStudentRelationships':
      if (after?.status === 'active' && before?.status !== 'active') {
        return { to: 'both', subject: 'Vínculo confirmado', text: (n) => `${n.student} agora é aluno de ${n.teacher}.` };
      }
      return before?.status === 'active' && after?.status !== 'active'
        ? { to: 'both', subject: 'Vínculo encerrado', text: (n) => `${n.student} não é mais aluno de ${n.teacher}.` } : null;
    case 'bookings':
      return before && after?.status === 'completed' && before.status !== 'completed'
        ? { to: 'student', subject: 'Aula concluída', text: (n) => `${n.teacher} marcou sua aula como realizada.` } : null;
    default:
      return null;
  }
}

/** mail = { getMailToken(teacherId) -> token|null, sendEmail(token, message) } */
export async function announce(db, { collection, before, after, eventId, appUrl }, mail) {
  const event = describeEvent(collection, before, after);
  if (!event) return { sent: 0, failed: 0 };
  const data = after || before;
  if (event.needsPublishedCourse && (await db.doc(`courses/${data.courseId}`).get()).data()?.status !== 'published') {
    return { sent: 0, failed: 0 };
  }
  const read = async (id) => (id ? { ...(await db.doc(`users/${id}`).get()).data(), id } : { id: '' });
  const student = await read(data.studentId);
  // O progresso não guarda o professor: vale o atual do aluno.
  const teacherId = data.teacherId || student.activeTeacherId;
  const teacher = await read(teacherId);
  // Ações em série (uma semana de horários, várias marcações) geram um aviso só.
  const key = event.oncePerWindow
    ? `${collection}-${data.studentId || teacherId}-${Math.floor(Date.now() / ANNOUNCE_EVERY)}` : `event-${eventId}`;
  let people = { student: [student], teacher: [teacher], both: [student, teacher] }[event.to];
  if (event.to === 'students') {
    people = (await db.collection('users').where('activeTeacherId', '==', data.teacherId).get()).docs.map((d) => ({ ...d.data(), id: d.id }));
  }
  people = people.filter((p) => p.email && !['suspended', 'inactive'].includes(p.status));
  if (!people.length) return { sent: 0, failed: 0 };
  const token = await mail.getMailToken(teacherId);
  if (!token) {
    console.warn('No connected Google account to send e-mail', collection, eventId);
    return { sent: 0, failed: people.length };
  }

  const line = event.text({ teacher: teacher.name || 'Seu professor', student: student.name || 'O aluno' });
  const result = { sent: 0, failed: 0 };
  const deliver = async (person) => {
    const delivery = db.doc(`emailDeliveries/${key}-${person.id}`);
    try {
      await delivery.create({ createdAt: FieldValue.serverTimestamp() });
    } catch (error) {
      if (error.code === 6) return; // Já enviado: gatilhos podem disparar mais de uma vez.
      throw error;
    }
    try {
      await mail.sendEmail(token, {
        to: person.email, subject: event.subject,
        text: `Olá, ${person.name || ''}!\n\n${line}\n\nAcesse: ${appUrl}\n\nEasy English`,
      });
      result.sent += 1;
    } catch (error) {
      console.error('Announcement failed', collection, person.id, error.message);
      result.failed += 1;
      await delivery.delete();
    }
  };
  for (let i = 0; i < people.length; i += 5) await Promise.all(people.slice(i, i + 5).map(deliver));
  return result;
}
