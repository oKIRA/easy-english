import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onDocumentDeleted, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import { deleteOwnContent, deleteRecord, deleteUserData } from './src/admin.js';
import { announce } from './src/announce.js';
import { submitAssessment } from './src/assessments.js';
import { removeFile, UPLOAD_WINDOW } from './src/files.js';
import { inviteStudent as createInvite, linkEmail, listTeachers, requestTeacher as createRequest, respondLink } from './src/links.js';
import * as google from './src/google.js';
import { AgendaError, bookLesson, cancelLesson, listOpenSlots, reopenLesson, rescheduleLesson } from './src/scheduling.js';
import { applyZoomRoom, changeKind, pendingKind, syncBooking } from './src/sync.js';

const DATABASE = 'ai-studio-fluentlyplatafor-d7e5d02c-1db0-45e7-a1ca-653dfda9c1be';
// Precisa ser o mesmo oAuthClientId de src/infrastructure/firebase/firebaseConfig.ts.
const CLIENT_ID = '897734142273-peq7mgkvumf510541nrqb3gkahuvd783.apps.googleusercontent.com';
const BUCKET = 'project-0b7fa24f-789e-42eb-980.firebasestorage.app';
const OWNER_EMAIL = 'luan.c.oliveira11@gmail.com';
const clientSecret = defineSecret('GOOGLE_OAUTH_CLIENT_SECRET');

setGlobalOptions({
  region: 'us-west1',
  maxInstances: 5,
  // A conta padrão do projeto não tem permissão no Firestore nem no Authentication; esta tem.
  serviceAccount: 'firebase-adminsdk-fbsvc@project-0b7fa24f-789e-42eb-980.iam.gserviceaccount.com',
});
const db = getFirestore(initializeApp(), DATABASE);
const withGoogle = { secrets: [clientSecret] };

// googleTokens não tem regra no firestore.rules, portanto nenhum cliente consegue ler.
const tokenRef = (uid) => db.doc(`googleTokens/${uid}`);
const connectionRef = (uid) => db.doc(`integrationConnections/${uid}-calendar`);

const markDisconnected = (uid) => Promise.all([
  tokenRef(uid).delete(),
  connectionRef(uid).set({
    userId: uid, provider: 'google_calendar', status: 'disconnected', updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true }),
]);

async function getToken(uid) {
  const refreshToken = (await tokenRef(uid).get()).data()?.refreshToken;
  if (!refreshToken) return null;
  try {
    return await google.refreshAccessToken(refreshToken, CLIENT_ID, clientSecret.value());
  } catch (error) {
    if (error.status !== 'invalid_grant') throw error;
    await markDisconnected(uid);
    return null;
  }
}

/** Compromissos do Google que ocupam o professor. Uma falha do Google não impede a reserva. */
async function getBusy(uid, timeMin, timeMax) {
  try {
    const token = await getToken(uid);
    return token ? (await google.listEvents(token, timeMin, timeMax)).filter((e) => e.busy && !e.bookingId) : [];
  } catch (error) {
    console.error('Google busy lookup failed', uid, error.message);
    return [];
  }
}

/** Conta que envia o e-mail: a do professor ou, se ele não conectou o Google, a do administrador principal. */
async function getMailToken(teacherId) {
  const token = await getToken(teacherId).catch((error) => {
    console.error('Teacher token failed', teacherId, error.message);
    return null;
  });
  if (token) return token;
  const owner = await db.collection('users').where('email', '==', OWNER_EMAIL).limit(1).get();
  return owner.empty ? null : getToken(owner.docs[0].id);
}

const googleClient = { ...google, getToken, getMailToken };

function callable(options, handler) {
  return onCall(options, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta para continuar.');
    if (request.auth.token.email_verified !== true) {
      throw new HttpsError('permission-denied', 'Confirme seu e-mail antes de continuar.');
    }
    try {
      const status = (await db.doc(`users/${uid}`).get()).data()?.status;
      if (status === 'suspended' || status === 'inactive') {
        throw new HttpsError('permission-denied', 'Sua conta está suspensa. Fale com a administração.');
      }
      return await handler(uid, request.data || {});
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      if (error instanceof AgendaError) throw new HttpsError(error.code, error.message);
      console.error(error);
      if (error instanceof google.GoogleError) {
        throw new HttpsError('unavailable', `O Google recusou a operação: ${error.message}`);
      }
      throw new HttpsError('internal', 'Não foi possível concluir a operação. Tente novamente.');
    }
  });
}

function requireText(value, name) {
  if (typeof value !== 'string' || !value || value.length > 1500 || (name.endsWith('Id') && value.includes('/'))) {
    throw new HttpsError('invalid-argument', `Campo inválido: ${name}.`);
  }
  return value;
}

async function requireRole(uid, roles, message) {
  const role = (await db.doc(`users/${uid}`).get()).data()?.role;
  if (!roles.includes(role)) throw new HttpsError('permission-denied', message);
}
const requireTeacher = (uid) => requireRole(uid, ['teacher', 'admin'], 'Recurso exclusivo de professores.');
const requireAdmin = (uid) => requireRole(uid, ['admin'], 'Recurso exclusivo de administradores.');

export const connectGoogle = callable(withGoogle, async (uid, { code }) => {
  await requireTeacher(uid);
  const tokens = await google.exchangeCode(requireText(code, 'code'), CLIENT_ID, clientSecret.value());
  const granted = String(tokens.scope || '').split(' ');
  if (!tokens.refresh_token || google.SCOPES.some((scope) => !granted.includes(scope))) {
    throw new HttpsError('failed-precondition', 'Marque as permissões de Agenda e de envio de e-mail na tela do Google.');
  }
  // O id_token chegou direto do Google por HTTPS, então basta decodificá-lo.
  const email = tokens.id_token
    ? JSON.parse(Buffer.from(tokens.id_token.split('.')[1], 'base64url').toString()).email || '' : '';
  await tokenRef(uid).set({ refreshToken: tokens.refresh_token, updatedAt: FieldValue.serverTimestamp() });
  await connectionRef(uid).set({
    userId: uid, provider: 'google_calendar', status: 'connected', scopes: google.SCOPES,
    externalAccountId: email, connectedAt: new Date().toISOString(), updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  return { email };
});

async function revokeGoogle(uid) {
  const refreshToken = (await tokenRef(uid).get()).data()?.refreshToken;
  if (!refreshToken) return;
  await google.revoke(refreshToken).catch((error) => console.warn('Revoke failed', error.message));
  await tokenRef(uid).delete();
}

export const disconnectGoogle = callable(withGoogle, async (uid) => {
  await revokeGoogle(uid);
  await markDisconnected(uid);
  return {};
});

export const getGoogleAgenda = callable(withGoogle, async (uid, { timeMin, timeMax }) => {
  await requireTeacher(uid);
  const span = new Date(timeMax) - new Date(timeMin);
  if (!(span > 0 && span <= 62 * 86400000)) throw new HttpsError('invalid-argument', 'Período inválido.');
  const token = await getToken(uid);
  if (!token) return { connected: false, events: [] };
  const events = await google.listEvents(token, new Date(timeMin).toISOString(), new Date(timeMax).toISOString());
  return { connected: true, events: events.filter((event) => !event.bookingId) };
});

/** Reenvia ao Google o que ficou pendente (ex.: aulas marcadas antes de o professor conectar a conta). */
export const syncPendingLessons = callable({ ...withGoogle, timeoutSeconds: 300 }, async (uid) => {
  await requireTeacher(uid);
  if (!(await getToken(uid))) throw new HttpsError('failed-precondition', 'Conecte sua conta Google primeiro.');
  const snap = await db.collection('bookings').where('teacherId', '==', uid).get();
  const pending = snap.docs.map((d) => ({ ...d.data(), id: d.id })).filter((b) =>
    new Date(b.startAt) > new Date()
    && (b.status === 'confirmed' || b.status === 'pending' || (b.status === 'cancelled' && b.googleCalendarEventId))
    && (b.calendarSyncStatus !== 'synced' || (b.emailStatus && b.emailStatus !== 'sent')));
  let synced = 0;
  for (const booking of pending) {
    const result = await syncBooking(db, booking, pendingKind(booking), googleClient);
    if (result.calendarSyncStatus === 'synced' && result.emailStatus === 'sent') synced += 1;
  }
  await connectionRef(uid).set({ lastSyncAt: new Date().toISOString() }, { merge: true });
  return { synced, failed: pending.length - synced };
});

export const getOpenSlots = callable(withGoogle, (uid) => listOpenSlots(db, uid, getBusy));

export const bookSlot = callable(withGoogle, (uid, { slotId, notes }) =>
  bookLesson(db, { studentId: uid, slotId: requireText(slotId, 'slotId'), notes: notes || '' }, getBusy));

export const cancelBooking = callable({}, (uid, { bookingId }) =>
  cancelLesson(db, { uid, bookingId: requireText(bookingId, 'bookingId') }));

export const rescheduleBooking = callable({}, (uid, { bookingId, startAt }) =>
  rescheduleLesson(db, { uid, bookingId: requireText(bookingId, 'bookingId'), startAt: requireText(startAt, 'startAt') }));

export const reopenBooking = callable({ ...withGoogle, timeoutSeconds: 120 }, async (uid, { bookingId }) => {
  const { teacherId } = await reopenLesson(db, { uid, bookingId: requireText(bookingId, 'bookingId') });
  try {
    // Enquanto estava como feita, a aula não recebeu as trocas de sala.
    const zoom = (await db.doc(`integrationConnections/${teacherId}-zoom`).get()).data();
    await applyZoomRoom(db, zoom, googleClient, `${bookingId}-${Date.now()}`);
  } catch (error) {
    console.error('Zoom room after reopen failed', bookingId, error);
  }
  return { status: 'confirmed' };
});

/** As regras do Storage não enxergam o papel no banco: quem ensina recebe uma autorização temporária no login. */
export const authorizeUpload = callable({}, async (uid) => {
  await requireTeacher(uid);
  const { customClaims } = await getAuth().getUser(uid);
  await getAuth().setCustomUserClaims(uid, { ...customClaims, uploadUntil: Date.now() + UPLOAD_WINDOW });
  return {};
});

export const submitQuiz = callable({}, (uid, { assessmentId, answers }) =>
  submitAssessment(db, { studentId: uid, assessmentId: requireText(assessmentId, 'assessmentId'), answers }));

const APP_URL = 'https://easyenglish-app.web.app';

/** Sem nenhuma conta conectada para enviar o aviso, o pedido vale do mesmo jeito. */
async function emailLink(request) {
  try {
    const token = await getMailToken(request.teacherId);
    const teacher = (await db.doc(`users/${request.teacherId}`).get()).data();
    const message = linkEmail(request, teacher?.email, APP_URL);
    if (!token || !message) return false;
    await google.sendEmail(token, message);
    return true;
  } catch (error) {
    console.error('Link email failed', request.id, error.message);
    return false;
  }
}

export const getTeachers = callable({}, async () => ({ teachers: await listTeachers(db) }));

export const requestTeacher = callable(withGoogle, async (uid, { teacherId, message }) => ({
  emailSent: await emailLink(await createRequest(db, { studentId: uid, teacherId: requireText(teacherId, 'teacherId'), message })),
}));

export const inviteStudent = callable(withGoogle, async (uid, { email, message }) => ({
  emailSent: await emailLink(await createInvite(db, { teacherId: uid, email, message })),
}));

export const respondLinkRequest = callable(withGoogle, async (uid, { requestId, action }) => {
  const request = await respondLink(db, { uid, id: requireText(requestId, 'requestId'), action });
  await emailLink(request);
  return { status: request.status };
});

const deletion = {
  cancelOnGoogle: (booking) => syncBooking(db, booking, 'cancelled', googleClient),
  revokeGoogle,
  deleteLogin: (userId) => getAuth().deleteUser(userId).catch((error) => {
    if (error.code !== 'auth/user-not-found') throw error;
  }),
};

export const adminDeleteUser = callable({ ...withGoogle, timeoutSeconds: 300 }, async (uid, { userId, keepAccount }) => {
  await requireAdmin(uid);
  return deleteUserData(db, {
    actorId: uid, userId: requireText(userId, 'userId'), keepAccount: keepAccount === true, ownerEmail: OWNER_EMAIL,
  }, deletion);
});

export const adminDeleteRecord = callable({ ...withGoogle, timeoutSeconds: 120 }, async (uid, { collection, id }) => {
  await requireAdmin(uid);
  return deleteRecord(db, { actorId: uid, collection, id: requireText(id, 'recordId') }, deletion);
});

export const deleteContent = callable({ timeoutSeconds: 120 }, async (uid, { collection, id }) => {
  await requireTeacher(uid);
  return deleteOwnContent(db, { uid, collection, id: requireText(id, 'contentId') });
});

const announceWrite = (collection, event) => announce(db, {
  collection, before: event.data?.before.data(), after: event.data?.after.data(), eventId: event.id, appUrl: APP_URL,
}, googleClient);

const announcer = (collection) => onDocumentWritten(
  { document: `${collection}/{id}`, database: DATABASE, ...withGoogle },
  (event) => announceWrite(collection, event),
);

export const announceCourse = announcer('courses');
export const announceLesson = announcer('lessons');
export const announceAsset = announcer('learningAssets');
export const announceAssessment = announcer('assessments');
export const announceMaterial = announcer('studentMaterials');
export const announceFeedback = announcer('studentFeedback');
export const announceQuestion = announcer('studentQuestions');
export const announceResult = announcer('assessmentResults');
export const announceSlots = announcer('availabilitySlots');
export const announceDashboard = announcer('studentDashboards');
export const announceProgress = announcer('studentProgress');
export const announceLink = announcer('teacherStudentRelationships');

// Vale para qualquer exclusão: pela tela do professor, pelo administrador ou junto com a conta.
const fileCleaner = (collection) => onDocumentDeleted(
  { document: `${collection}/{id}`, database: DATABASE },
  (event) => removeFile(getStorage().bucket(BUCKET), collection, event.params.id, event.data?.data()),
);
export const onMediaDeleted = fileCleaner('mediaAssets');
export const onCourseDeleted = fileCleaner('courses');
export const onProgressDeleted = fileCleaner('studentProgress');

export const onZoomRoomSaved = onDocumentWritten(
  { document: 'integrationConnections/{id}', database: DATABASE, timeoutSeconds: 300, ...withGoogle },
  (event) => applyZoomRoom(db, event.data?.after.data(), googleClient, event.id),
);

export const onBookingWritten = onDocumentWritten(
  { document: 'bookings/{bookingId}', database: DATABASE, ...withGoogle },
  async (event) => {
    const after = event.data?.after.data();
    const kind = changeKind(event.data?.before.data(), after);
    if (!kind) {
      await announceWrite('bookings', event);
      return;
    }
    try {
      await syncBooking(db, { ...after, id: event.params.bookingId }, kind, googleClient);
    } catch (error) {
      console.error('Booking sync failed', event.params.bookingId, error);
      await event.data.after.ref.update({ calendarSyncStatus: 'failed', emailStatus: 'failed' });
    }
  },
);
