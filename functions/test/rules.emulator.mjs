import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';

let env;
const as = (uid, email = `${uid}@example.com`) => env.authenticatedContext(uid, { email, email_verified: true }).firestore();
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-rules', firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  });
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const seed = {
      'users/t': { role: 'teacher' }, 'users/a': { role: 'student', activeTeacherId: 't' }, 'users/x': { role: 'student' },
      'availabilitySlots/free': { teacherId: 't', status: 'available' }, 'availabilitySlots/taken': { teacherId: 't', status: 'booked' },
      'bookings/b': { teacherId: 't', studentId: 'a', status: 'confirmed' }, 'googleTokens/t': { refreshToken: 'secret' },
      'linkRequests/l': { teacherId: 't', studentEmail: 'a@example.com', status: 'pending' }, 'users/adm': { role: 'admin' }, 'users/susp': { role: 'teacher', status: 'suspended' },
      'assessments/q': { teacherId: 't', status: 'published' }, 'notifications/n': { userId: 'a' }, 'auditLogs/g': { actorId: 't' },
      'courses/c': { teacherId: 't', status: 'published' }, 'learningAssets/m': { courseId: 'c', teacherId: 't', status: 'published' },
      'userInvitations/new@example.com': { email: 'new@example.com', role: 'teacher' },
    };
    for (const [path, data] of Object.entries(seed)) await setDoc(doc(db, path), data);
  });
});
after(() => env.cleanup());

test('ninguém lê o token do Google', async () => {
  await assertFails(getDoc(doc(as('t'), 'googleTokens/t')));
  await assertFails(getDoc(doc(as('adm', 'luan.c.oliveira11@gmail.com'), 'googleTokens/t')));
});

test('aluno não reserva nem altera pelo banco, só pelas funções', async () => {
  await assertFails(updateDoc(doc(as('a'), 'availabilitySlots/free'), { status: 'booked' }));
  await assertFails(setDoc(doc(as('a'), 'bookings/n'), { teacherId: 't', studentId: 'a', status: 'confirmed' }));
  await assertFails(updateDoc(doc(as('a'), 'bookings/b'), { status: 'cancelled' }));
  await assertSucceeds(updateDoc(doc(as('a'), 'bookings/b'), { studentCalendarSyncStatus: 'synced' }));
  await assertFails(getDoc(doc(as('x'), 'availabilitySlots/free')));
});

test('professor abre, bloqueia e consulta a agenda, sem tocar em horário reservado', async () => {
  const db = as('t');
  await assertSucceeds(setDoc(doc(db, 'availabilitySlots/n'), { teacherId: 't', status: 'available' }));
  await assertSucceeds(updateDoc(doc(db, 'availabilitySlots/free'), { status: 'blocked' }));
  await assertFails(updateDoc(doc(db, 'availabilitySlots/taken'), { status: 'available' }));
  await assertFails(deleteDoc(doc(db, 'availabilitySlots/taken')));
  await assertSucceeds(getDocs(query(collection(db, 'availabilitySlots'), where('teacherId', '==', 't'))));
  await assertSucceeds(getDocs(query(collection(db, 'bookings'), where('teacherId', '==', 't'))));
  await assertFails(updateDoc(doc(db, 'bookings/b'), { startAt: 'x' }));
  await assertSucceeds(updateDoc(doc(db, 'bookings/b'), { status: 'completed' }));
});

test('primeiro acesso: professor convidado e aluno comum criam o perfil', async () => {
  const teacher = as('new');
  await assertSucceeds(getDoc(doc(teacher, 'userInvitations/new@example.com')));
  const batch = writeBatch(teacher);
  batch.set(doc(teacher, 'users/new'), { email: 'new@example.com', role: 'teacher', status: 'active' });
  batch.set(doc(teacher, 'teacherProfiles/new'), { teacherId: 'new' });
  batch.delete(doc(teacher, 'userInvitations/new@example.com'));
  await assertSucceeds(batch.commit());
  await assertSucceeds(getDoc(doc(as('s'), 'userInvitations/s@example.com')));
  await assertSucceeds(setDoc(doc(as('s'), 'users/s'), { email: 's@example.com', role: 'student', status: 'active' }));
  await assertFails(setDoc(doc(as('z'), 'users/z'), { email: 'z@example.com', role: 'teacher', status: 'active' }));
});

test('aluno lê as atividades e materiais do seu professor, mas não cria nem apaga nada', async () => {
  const db = as('a');
  await assertSucceeds(getDocs(query(collection(db, 'assessments'), where('teacherId', '==', 't'), where('status', '==', 'published'))));
  await assertSucceeds(getDocs(query(collection(db, 'learningAssets'),
    where('courseId', '==', 'c'), where('teacherId', '==', 't'), where('status', '==', 'published'))));
  for (const name of ['courses', 'modules', 'lessons', 'learningAssets', 'studentMaterials', 'studentFeedback', 'assessments',
    'assessmentResults', 'availabilitySlots', 'bookings', 'teacherStudentRelationships', 'mediaAssets', 'notifications',
    'calendarEvents', 'studentProfiles', 'userInvitations', 'storageQuotas']) {
    await assertFails(setDoc(doc(db, name, 'novo'), { teacherId: 't', studentId: 'a', userId: 'a', courseId: 'c', status: 'submitted' }));
  }
  for (const path of ['users/a', 'courses/c', 'assessments/q', 'learningAssets/m', 'bookings/b', 'notifications/n', 'auditLogs/g']) {
    await assertFails(deleteDoc(doc(db, path)));
  }
  await assertFails(updateDoc(doc(db, 'users/a'), { role: 'admin' }));
  await assertFails(setDoc(doc(as('novo'), 'users/novo'), { email: 'novo@example.com', role: 'student', status: 'active', activeTeacherId: 't' }));
});

test('pedidos de vínculo: só os envolvidos leem e ninguém se vincula sem aceite', async () => {
  const pending = where('status', '==', 'pending');
  const requests = (db) => collection(db, 'linkRequests');
  await assertSucceeds(getDocs(query(requests(as('a')), where('studentEmail', '==', 'a@example.com'), pending)));
  await assertSucceeds(getDocs(query(requests(as('t')), where('teacherId', '==', 't'), pending)));
  await assertSucceeds(getDocs(query(requests(as('adm')), pending)));
  await assertFails(getDoc(doc(as('x'), 'linkRequests/l')));
  await assertFails(updateDoc(doc(as('a'), 'linkRequests/l'), { status: 'accepted' }));
  await assertFails(updateDoc(doc(as('t'), 'linkRequests/l'), { status: 'accepted' }));
  await assertFails(setDoc(doc(as('t'), 'teacherStudentRelationships/r'), { teacherId: 't', studentId: 'x', status: 'active' }));
});

test('dashboard: professor do aluno monta, aluno só marca o que fez', async () => {
  const progress = { studentId: 'a', done: { 'item-1': 'x' } };
  await assertSucceeds(setDoc(doc(as('t'), 'studentDashboards/a'), { studentId: 'a', teacherId: 't', items: [] }));
  await assertSucceeds(getDoc(doc(as('a'), 'studentDashboards/a')));
  await assertFails(setDoc(doc(as('a'), 'studentDashboards/a'), { studentId: 'a', items: [{}] }));
  await assertFails(setDoc(doc(as('t'), 'studentDashboards/x'), { studentId: 'x' }));
  await assertSucceeds(setDoc(doc(as('a'), 'studentProgress/a'), progress));
  await assertFails(setDoc(doc(as('a'), 'studentProgress/a'), { ...progress, nota: 10 }));
  const look = (appearance) => setDoc(doc(as('a'), 'studentProgress/a'), { studentId: 'a', appearance }, { merge: true });
  await assertSucceeds(look({ color: 'pink', emoji: '🚀' }));
  assert.deepEqual((await getDoc(doc(as('a'), 'studentProgress/a'))).data().done, progress.done);
  await assertFails(look({ color: 'x'.repeat(21) }));
  await assertFails(look({ url: 'x' }));
  const image = (uid, slot) => `https://firebasestorage.googleapis.com/v0/b/project-0b7fa24f-789e-42eb-980.firebasestorage.app/o/dashboard-images%2F${uid}%2F${slot}?alt=media&token=1-2`;
  await assertSucceeds(look({ color: '#12aBcF', accent: '#000000', coverUrl: image('a', 'cover'), iconUrl: image('a', 'icon') }));
  await assertSucceeds(look({ coverUrl: '', iconUrl: '' }));
  await assertFails(look({ color: '#12' }));
  await assertFails(look({ accent: 'url(x)' }));
  await assertFails(look({ coverUrl: image('x', 'cover') }));
  await assertFails(look({ coverUrl: 'https://rastreador.com/x.png' }));
  await env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), 'users/n'), { role: 'student', activeTeacherId: 't' }));
  await assertSucceeds(setDoc(doc(as('n'), 'studentProgress/n'), { studentId: 'n', appearance: { color: 'pink' } }, { merge: true }));
  await assertFails(setDoc(doc(as('x'), 'studentProgress/a'), progress));
  await assertFails(setDoc(doc(as('t'), 'studentProgress/a'), progress));
  await assertFails(deleteDoc(doc(as('a'), 'studentProgress/a')));
  await assertSucceeds(getDoc(doc(as('t'), 'studentProgress/a')));
  await assertFails(getDoc(doc(as('x'), 'studentProgress/a')));
});

test('perguntas: aluno pergunta ao próprio professor e só ele responde', async () => {
  const question = { studentId: 'a', studentName: 'A', teacherId: 't', title: '', question: 'Por quê?', answer: '', status: 'open', createdAt: 'x' };
  const ref = (uid, id = 'p') => doc(as(uid), 'studentQuestions', id);
  await assertSucceeds(setDoc(ref('a'), question));
  await assertFails(setDoc(ref('a', 'p2'), { ...question, teacherId: 'outro' }));
  await assertFails(setDoc(ref('a', 'p2'), { ...question, status: 'answered', answer: 'eu mesmo' }));
  await assertFails(setDoc(ref('x', 'p2'), question));
  await assertFails(updateDoc(ref('a'), { answer: 'ok', status: 'answered' }));
  await assertFails(getDoc(ref('x')));
  await assertFails(updateDoc(ref('t'), { question: 'outra', answer: 'ok', status: 'answered' }));
  await assertSucceeds(updateDoc(ref('t'), { answer: 'Porque sim.', status: 'answered', answeredAt: 'x' }));
  await assertSucceeds(getDocs(query(collection(as('a'), 'studentQuestions'), where('studentId', '==', 'a'))));
  await assertSucceeds(getDocs(query(collection(as('t'), 'studentQuestions'), where('teacherId', '==', 't'))));
});

test('gabarito: professor grava junto com a avaliação e o aluno nunca lê', async () => {
  const save = (uid, id) => {
    const db = as(uid);
    const batch = writeBatch(db);
    batch.set(doc(db, 'assessments', id), { teacherId: uid, status: 'published' });
    batch.set(doc(db, 'assessmentKeys', id), { teacherId: uid, assessmentId: id, answers: { 1: 'x' } });
    return batch.commit();
  };
  await assertSucceeds(save('t', 'nova'));
  await assertSucceeds(getDoc(doc(as('t'), 'assessmentKeys/nova')));
  await assertFails(getDoc(doc(as('a'), 'assessmentKeys/nova')));
  await assertFails(save('a', 'do-aluno'));
  await assertFails(setDoc(doc(as('new'), 'assessmentKeys/nova'), { teacherId: 'new', answers: {} }));
});

test('aulas do curso: professor lê todas as suas; aluno, só as publicadas', async () => {
  const lessons = (db, ...filters) => getDocs(query(collection(db, 'lessons'), where('courseId', '==', 'c'), ...filters));
  await assertSucceeds(lessons(as('t')));
  await assertSucceeds(lessons(as('a'), where('status', '==', 'published')));
  await assertFails(lessons(as('a')));
  await assertFails(lessons(as('x'), where('status', '==', 'published')));
});

test('conta suspensa perde o acesso; professor não apaga dados de outros', async () => {
  await assertFails(setDoc(doc(as('susp'), 'courses/z'), { teacherId: 'susp' }));
  await assertFails(deleteDoc(doc(as('t'), 'users/a')));
  await assertFails(deleteDoc(doc(as('t'), 'auditLogs/g')));
});

test('administrador apaga qualquer dado', async () => {
  for (const path of ['learningAssets/m', 'courses/c', 'assessments/q', 'bookings/b', 'notifications/n', 'auditLogs/g', 'users/a', 'users/t']) {
    await assertSucceeds(deleteDoc(doc(as('adm'), path)));
  }
});
