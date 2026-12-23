import { createHash } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { AgendaError } from './scheduling.js';

const isActive = (user) => Boolean(user) && !['suspended', 'inactive'].includes(user.status);
// Mesma regra de src/shared/roles.ts: o administrador também é professor (padrão) ou aluno.
const isStudent = (user) => user?.role === 'student' || (user?.role === 'admin' && user.adminProfile === 'student');
const canTeach = (user) => isActive(user) && ['teacher', 'admin'].includes(user.role) && !isStudent(user);
const cleanEmail = (email) => String(email || '').trim().toLowerCase();

// Um pedido por par aluno-professor. A chave é o e-mail para o professor poder convidar quem ainda não tem conta.
export const requestId = (teacherId, email) =>
  `${teacherId}_${createHash('sha256').update(cleanEmail(email)).digest('hex').slice(0, 32)}`;

export async function listTeachers(db) {
  const [users, profiles] = await Promise.all([
    db.collection('users').where('role', 'in', ['teacher', 'admin']).get(), db.collection('teacherProfiles').get(),
  ]);
  const byId = new Map(profiles.docs.map((d) => [d.id, d.data()]));
  return users.docs
    // Administrador só aparece se for professor administrador ou já tiver perfil de professor.
    .filter((d) => canTeach(d.data())
      && (d.data().role === 'teacher' || d.data().adminProfile === 'teacher' || byId.has(d.id))
      && byId.get(d.id)?.isAcceptingStudents !== false)
    .map((d) => ({
      id: d.id, name: d.data().name || 'Professor', photoURL: d.data().photoURL || null,
      bio: byId.get(d.id)?.bio || '', specialties: byId.get(d.id)?.specialties || [],
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function openRequest(db, { teacher, student, email, initiatedBy, message }) {
  const ref = db.doc(`linkRequests/${requestId(teacher.id, email)}`);
  return db.runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data();
    if (current?.status === 'pending') {
      throw new AgendaError('already-exists', current.initiatedBy === initiatedBy
        ? 'Já existe um pedido aguardando resposta.'
        : 'A outra pessoa já enviou um pedido. Responda-o na lista de pendentes.');
    }
    const request = {
      id: ref.id, teacherId: teacher.id, teacherName: teacher.name || 'Professor',
      studentId: student?.id || null, studentName: student?.name || '', studentEmail: email,
      initiatedBy, message: String(message || '').slice(0, 500), status: 'pending',
      createdAt: new Date().toISOString(), respondedAt: null,
    };
    tx.set(ref, request);
    const target = initiatedBy === 'student' ? teacher.id : student?.id;
    if (target) {
      tx.set(db.collection('notifications').doc(), {
        userId: target, type: 'system', relatedEntityId: ref.id, readAt: null, createdAt: request.createdAt,
        title: initiatedBy === 'student' ? 'Novo pedido de aluno' : 'Convite de professor',
        message: initiatedBy === 'student'
          ? `${request.studentName || email} quer ser seu aluno.` : `${request.teacherName} convidou você para ser aluno.`,
      });
    }
    return request;
  });
}

export async function requestTeacher(db, { studentId, teacherId, message }) {
  const [studentSnap, teacherSnap, profile] = await Promise.all([
    db.doc(`users/${studentId}`).get(), db.doc(`users/${teacherId}`).get(), db.doc(`teacherProfiles/${teacherId}`).get(),
  ]);
  const student = studentSnap.data();
  if (!isStudent(student)) throw new AgendaError('permission-denied', 'Recurso exclusivo de alunos.');
  if (!canTeach(teacherSnap.data()) || profile.data()?.isAcceptingStudents === false) {
    throw new AgendaError('failed-precondition', 'Este professor não está aceitando alunos.');
  }
  if (student.activeTeacherId === teacherId) throw new AgendaError('already-exists', 'Este já é o seu professor.');
  return openRequest(db, {
    teacher: { ...teacherSnap.data(), id: teacherId }, student: { ...student, id: studentId },
    email: cleanEmail(student.email), initiatedBy: 'student', message,
  });
}

export async function inviteStudent(db, { teacherId, email: rawEmail, message }) {
  const email = cleanEmail(rawEmail);
  if (!/^[^\s@,;<>/]+@[^\s@,;<>/]+\.[^\s@,;<>/]+$/.test(email) || email.length > 200) {
    throw new AgendaError('invalid-argument', 'Informe um e-mail válido.');
  }
  const [teacherSnap, users] = await Promise.all([
    db.doc(`users/${teacherId}`).get(), db.collection('users').where('email', '==', email).limit(1).get(),
  ]);
  if (!canTeach(teacherSnap.data())) throw new AgendaError('permission-denied', 'Recurso exclusivo de professores.');
  const found = users.docs[0];
  if (found && !isStudent(found.data())) {
    throw new AgendaError('failed-precondition', 'Este e-mail não pertence a uma conta de aluno.');
  }
  if (found?.data().activeTeacherId === teacherId) throw new AgendaError('already-exists', 'Este aluno já é seu.');
  return openRequest(db, {
    teacher: { ...teacherSnap.data(), id: teacherId }, email, initiatedBy: 'teacher', message,
    // O nome só aparece depois do aceite: assim o convite não revela quem tem conta.
    student: found ? { id: found.id } : null,
  }).then((request) => ({ ...request, studentId: null }));
}

/** Quem recebeu o pedido aceita ou recusa; quem enviou pode cancelar. O administrador pode tudo. */
export async function respondLink(db, { uid, id, action }) {
  if (!['accept', 'decline', 'cancel'].includes(action)) throw new AgendaError('invalid-argument', 'Resposta inválida.');
  const ref = db.doc(`linkRequests/${id}`);
  return db.runTransaction(async (tx) => {
    const [snap, actorSnap] = await Promise.all([tx.get(ref), tx.get(db.doc(`users/${uid}`))]);
    const request = snap.data();
    const actor = actorSnap.data();
    const side = !request ? null : request.teacherId === uid ? 'teacher'
      : isStudent(actor) && cleanEmail(actor.email) === request.studentEmail ? 'student' : null;
    const allowed = request && (actor?.role === 'admin'
      || (side && (action === 'cancel' ? side === request.initiatedBy : side !== request.initiatedBy)));
    if (!allowed) throw new AgendaError('permission-denied', 'Você não pode responder a este pedido.');
    if (request.status !== 'pending') throw new AgendaError('failed-precondition', 'Este pedido já foi respondido.');
    const now = new Date().toISOString();
    if (action !== 'accept') {
      const status = action === 'cancel' ? 'cancelled' : 'declined';
      tx.update(ref, { status, respondedAt: now });
      return { ...request, status };
    }

    const [students, teacherSnap] = await Promise.all([
      tx.get(db.collection('users').where('email', '==', request.studentEmail).limit(1)),
      tx.get(db.doc(`users/${request.teacherId}`)),
    ]);
    const student = students.docs[0];
    if (!student || !isStudent(student.data()) || !isActive(student.data())) {
      throw new AgendaError('failed-precondition', 'O aluno ainda não criou a conta ou ela está suspensa.');
    }
    if (!canTeach(teacherSnap.data())) throw new AgendaError('failed-precondition', 'Este professor não está mais disponível.');
    const [previous, others] = await Promise.all([
      tx.get(db.collection('teacherStudentRelationships').where('studentId', '==', student.id).where('status', '==', 'active')),
      tx.get(db.collection('linkRequests').where('studentEmail', '==', request.studentEmail).where('status', '==', 'pending')),
    ]);

    previous.docs.forEach((d) => tx.update(d.ref, {
      status: 'ended', endedAt: now, endedBy: uid, endReason: 'Troca de professor', updatedAt: FieldValue.serverTimestamp(),
    }));
    others.docs.filter((d) => d.id !== id && d.data().initiatedBy === 'student')
      .forEach((d) => tx.update(d.ref, { status: 'cancelled', respondedAt: now }));
    const link = db.collection('teacherStudentRelationships').doc();
    tx.set(link, {
      id: link.id, studentId: student.id, teacherId: request.teacherId, status: 'active', assignedBy: uid, assignedAt: now,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
    tx.update(student.ref, { activeTeacherId: request.teacherId, updatedAt: FieldValue.serverTimestamp() });
    const accepted = { status: 'accepted', respondedAt: now, studentId: student.id, studentName: student.data().name || '' };
    tx.update(ref, accepted);
    for (const [userId, name] of [[student.id, request.teacherName], [request.teacherId, accepted.studentName || request.studentEmail]]) {
      tx.set(db.collection('notifications').doc(), {
        userId, type: 'system', title: 'Vínculo confirmado', message: `Você e ${name} agora estão vinculados.`,
        relatedEntityId: link.id, readAt: null, createdAt: now,
      });
    }
    tx.set(db.collection('auditLogs').doc(), {
      actorId: uid, actorName: actor?.name || '', action: 'ACCEPT_LINK_REQUEST', entityType: 'teacherStudentRelationships',
      entityId: link.id, metadata: { studentId: student.id, teacherId: request.teacherId }, createdAt: now,
    });
    return { ...request, ...accepted };
  });
}

/** E-mail para a pessoa que precisa saber do pedido ou da resposta. */
export function linkEmail(request, teacherEmail, appUrl) {
  const student = request.studentName || request.studentEmail;
  const toStudent = (subject, line) => ({ to: request.studentEmail, subject, text: `${line}\n\nAcesse: ${appUrl}\n\nEasy English` });
  const toTeacher = (subject, line) => ({ to: teacherEmail, subject, text: `${line}\n\nAcesse: ${appUrl}\n\nEasy English` });
  const note = request.message ? `\n\nMensagem: ${request.message}` : '';
  const fromStudent = request.initiatedBy === 'student';
  if (request.status === 'pending') {
    return fromStudent
      ? toTeacher('Novo pedido de aluno', `${student} quer ser seu aluno. Aceite ou recuse no menu Alunos.${note}`)
      : toStudent(`${request.teacherName} convidou você para aulas de inglês`,
        `${request.teacherName} convidou você para ser aluno no Easy English. Entre ou cadastre-se com este e-mail e responda no menu Professores.${note}`);
  }
  // O aceite cria o vínculo, e o gatilho dele (announce.js) avisa os dois.
  if (request.status !== 'declined') return null;
  return fromStudent
    ? toStudent(`${request.teacherName} recusou seu pedido`, `${request.teacherName} recusou seu pedido para ser aluno.`)
    : toTeacher(`${student} recusou seu convite`, `${student} recusou seu convite para ser aluno.`);
}
