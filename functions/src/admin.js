import { FieldValue } from 'firebase-admin/firestore';
import { AgendaError } from './scheduling.js';

// Coleções em que cada usuário aparece, e o campo que guarda o ID dele.
const USER_FIELDS = [
  ['teacherStudentRelationships', ['studentId', 'teacherId']],
  ['linkRequests', ['studentId', 'teacherId']],
  ['assessmentResults', ['studentId', 'teacherId']],
  ['bookings', ['studentId', 'teacherId']],
  ['studentMaterials', ['studentId', 'teacherId']],
  ['studentFeedback', ['studentId', 'teacherId']],
  ['studentQuestions', ['studentId', 'teacherId']],
  ['studentDashboards', ['studentId']],
  ['studentProgress', ['studentId']],
  ['integrationConnections', ['userId']],
  ['calendarEvents', ['userId']],
  ['notifications', ['userId']],
  ['availabilitySlots', ['teacherId']],
  ['assessments', ['teacherId']],
  ['assessmentKeys', ['teacherId']],
  ['learningAssets', ['teacherId']],
  ['mediaAssets', ['teacherId', 'ownerId']],
  ['lessons', ['teacherId']],
  ['courses', ['teacherId']],
];
// Apagar o registro da esquerda também apaga os dependentes.
const CHILDREN = {
  courses: [['modules', 'courseId'], ['lessons', 'courseId'], ['learningAssets', 'courseId']],
  modules: [['lessons', 'moduleId']],
  assessments: [['assessmentResults', 'assessmentId'], ['assessmentKeys', 'assessmentId']],
};
export const DELETABLE = [
  ...USER_FIELDS.map(([name]) => name),
  'modules', 'teacherProfiles', 'studentProfiles', 'storageQuotas', 'userInvitations', 'auditLogs',
];

const where = async (db, name, field, value) => (await db.collection(name).where(field, '==', value).get()).docs;

async function deleteAll(db, refs) {
  for (let i = 0; i < refs.length; i += 450) {
    const batch = db.batch();
    refs.slice(i, i + 450).forEach((ref) => batch.delete(ref));
    await batch.commit();
  }
}

async function collectChildren(db, name, id, refs) {
  for (const [child, field] of CHILDREN[name] || []) {
    for (const item of await where(db, child, field, id)) refs.set(item.ref.path, item.ref);
  }
}

/** Aula futura: tira do Google, avisa os dois e devolve o horário do professor. */
async function releaseBooking(db, snap, cancelOnGoogle, { freeSlot = true } = {}) {
  const booking = { ...snap.data(), id: snap.id };
  const open = booking.status === 'confirmed' || booking.status === 'pending';
  if (!open || new Date(booking.startAt) <= new Date()) return;
  try {
    await cancelOnGoogle(booking);
  } catch (error) {
    console.error('Google cancellation failed', booking.id, error.message);
  }
  if (!freeSlot || !booking.slotId) return;
  const slotRef = db.doc(`availabilitySlots/${booking.slotId}`);
  const slot = (await slotRef.get()).data();
  if (slot?.bookingId === booking.id) {
    await slotRef.update({ status: 'available', bookingId: null, updatedAt: FieldValue.serverTimestamp() });
  }
}

const audit = (db, actorId, action, entityType, entityId, metadata) => db.collection('auditLogs').add({
  actorId, action, entityType, entityId, metadata, createdAt: new Date().toISOString(),
});

/** Apaga os dados do usuário; sem keepAccount, apaga também o perfil e a conta de login. */
export async function deleteUserData(db, { actorId, userId, keepAccount, ownerEmail }, { cancelOnGoogle, revokeGoogle, deleteLogin }) {
  const userRef = db.doc(`users/${userId}`);
  const user = (await userRef.get()).data();
  if (!user) throw new AgendaError('not-found', 'Usuário não encontrado.');
  if (!keepAccount && (userId === actorId || user.email?.toLowerCase() === ownerEmail)) {
    throw new AgendaError('failed-precondition', 'Não é possível excluir a própria conta nem a do administrador principal.');
  }

  const refs = new Map();
  for (const [name, fields] of USER_FIELDS) {
    for (const field of fields) {
      for (const item of await where(db, name, field, userId)) {
        if (name === 'bookings') await releaseBooking(db, item, cancelOnGoogle, { freeSlot: field === 'studentId' });
        refs.set(item.ref.path, item.ref);
        await collectChildren(db, name, item.id, refs);
      }
    }
  }
  if (user.email) {
    for (const item of await where(db, 'linkRequests', 'studentEmail', user.email.toLowerCase())) refs.set(item.ref.path, item.ref);
  }
  for (const name of ['studentProfiles', 'teacherProfiles', 'storageQuotas']) {
    const snap = await db.doc(`${name}/${userId}`).get();
    if (snap.exists) refs.set(snap.ref.path, snap.ref);
  }
  await revokeGoogle(userId);
  for (const student of await where(db, 'users', 'activeTeacherId', userId)) {
    await student.ref.update({ activeTeacherId: FieldValue.delete() });
  }
  await deleteAll(db, [...refs.values()]);

  if (keepAccount) {
    await userRef.update({ activeTeacherId: FieldValue.delete() });
  } else {
    if (user.email) await db.doc(`userInvitations/${user.email.toLowerCase()}`).delete();
    // O perfil sai por último: se a exclusão do login falhar, dá para tentar de novo.
    await deleteLogin(userId);
    await userRef.delete();
  }
  await audit(db, actorId, keepAccount ? 'RESET_USER_PROFILE' : 'DELETE_USER', 'users', userId, { deletedDocuments: refs.size });
  return { deleted: refs.size };
}

/** Professor apaga o próprio conteúdo, com tudo o que depende dele. */
export async function deleteOwnContent(db, { uid, collection, id }) {
  if (!['courses', 'modules', 'lessons', 'assessments'].includes(collection)) {
    throw new AgendaError('invalid-argument', 'Tipo de conteúdo inválido.');
  }
  const data = (await db.doc(`${collection}/${id}`).get()).data();
  // O módulo não guarda o professor: vale o dono do curso.
  const owner = collection === 'modules' && data ? (await db.doc(`courses/${data.courseId}`).get()).data() : data;
  if (!owner || owner.teacherId !== uid) throw new AgendaError('permission-denied', 'Este conteúdo não é seu ou já foi excluído.');
  return deleteRecord(db, { actorId: uid, collection, id }, {});
}

export async function deleteRecord(db, { actorId, collection, id }, { cancelOnGoogle, revokeGoogle }) {
  if (!DELETABLE.includes(collection)) throw new AgendaError('invalid-argument', 'Tipo de registro inválido.');
  const snap = await db.doc(`${collection}/${id}`).get();
  if (!snap.exists) throw new AgendaError('not-found', 'Este registro já não existe.');
  const data = snap.data();
  const refs = new Map([[snap.ref.path, snap.ref]]);
  await collectChildren(db, collection, id, refs);

  if (collection === 'availabilitySlots' && data.status === 'booked') {
    throw new AgendaError('failed-precondition', 'Há uma aula neste horário. Exclua ou cancele a aula primeiro.');
  }
  if (collection === 'bookings') await releaseBooking(db, snap, cancelOnGoogle);
  if (collection === 'integrationConnections' && data.provider === 'google_calendar') await revokeGoogle(data.userId);
  if (collection === 'teacherStudentRelationships' && data.status === 'active') {
    const student = await db.doc(`users/${data.studentId}`).get();
    if (student.data()?.activeTeacherId === data.teacherId) {
      await student.ref.update({ activeTeacherId: FieldValue.delete() });
    }
  }
  await deleteAll(db, [...refs.values()]);
  await audit(db, actorId, 'DELETE_RECORD', collection, id, { deletedDocuments: refs.size });
  return { deleted: refs.size };
}
