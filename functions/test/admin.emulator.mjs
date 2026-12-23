import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { deleteOwnContent, deleteRecord, deleteUserData } from '../src/admin.js';
import { submitAssessment } from '../src/assessments.js';

const db = getFirestore(initializeApp({ projectId: 'demo-admin' }));
const exists = async (path) => (await db.doc(path).get()).exists;
const read = async (path) => (await db.doc(path).get()).data();
const soon = new Date(Date.now() + 86400000).toISOString();
let calls;
const deps = () => ({
  cancelOnGoogle: async (b) => { calls.push(`google:${b.id}`); },
  revokeGoogle: async (id) => { calls.push(`revoke:${id}`); },
  deleteLogin: async (id) => { calls.push(`login:${id}`); },
});
const ownerEmail = 'dono@example.com';

beforeEach(async () => {
  calls = [];
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-admin/databases/(default)/documents`, { method: 'DELETE' });
  const seed = {
    'users/adm': { role: 'admin', email: 'adm@example.com' }, 'users/own': { role: 'admin', email: ownerEmail },
    'users/t': { role: 'teacher', email: 't@example.com' }, 'users/t2': { role: 'teacher' },
    'users/a': { role: 'student', name: 'Ana', activeTeacherId: 't' },
    'teacherProfiles/t': {}, 'studentProfiles/a': {}, 'courses/c': { teacherId: 't' }, 'courses/c2': { teacherId: 't2' },
    'modules/m': { courseId: 'c' }, 'lessons/l': { courseId: 'c', moduleId: 'm', teacherId: 't' },
    'teacherStudentRelationships/r': { studentId: 'a', teacherId: 't', status: 'active' },
    'availabilitySlots/s': { teacherId: 't', status: 'booked', bookingId: 'b' },
    'bookings/b': { teacherId: 't', studentId: 'a', slotId: 's', status: 'confirmed', startAt: soon },
    'studentFeedback/f': { teacherId: 't', studentId: 'a' }, 'auditLogs/g': {},
    'assessments/q': { teacherId: 't', status: 'published', maxScore: 10, questions: [{ id: '1', type: 'multiple_choice', points: 10 }] },
    'assessmentKeys/q': { teacherId: 't', assessmentId: 'q', answers: { 1: 'x' } },
    'studentQuestions/p': { teacherId: 't', studentId: 'a' },
  };
  await Promise.all(Object.entries(seed).map(([path, data]) => db.doc(path).set(data)));
});

test('excluir professor apaga tudo dele, solta os alunos e preserva os demais', async () => {
  await deleteUserData(db, { actorId: 'adm', userId: 't', ownerEmail }, deps());
  for (const path of ['users/t', 'teacherProfiles/t', 'courses/c', 'modules/m', 'lessons/l', 'bookings/b', 'availabilitySlots/s', 'assessments/q', 'assessmentKeys/q', 'studentFeedback/f', 'studentQuestions/p']) {
    assert.equal(await exists(path), false, path);
  }
  assert.equal((await read('users/a')).activeTeacherId, undefined);
  assert.ok(await exists('courses/c2'));
  assert.deepEqual(calls, ['google:b', 'revoke:t', 'login:t']);
});

test('excluir aluno devolve o horário; resetar mantém a conta', async () => {
  await deleteUserData(db, { actorId: 'adm', userId: 'a', keepAccount: true, ownerEmail }, deps());
  assert.ok(await exists('users/a'));
  assert.equal(await exists('studentProfiles/a'), false);
  assert.equal((await read('availabilitySlots/s')).status, 'available');
  assert.ok(!calls.includes('login:a'));
  await deleteUserData(db, { actorId: 'adm', userId: 'a', ownerEmail }, deps());
  assert.equal(await exists('users/a'), false);
  assert.ok(await exists('courses/c'));
});

test('protege a própria conta, o administrador principal e o perfil se o login falhar', async () => {
  await assert.rejects(deleteUserData(db, { actorId: 'adm', userId: 'adm', ownerEmail }, deps()), { code: 'failed-precondition' });
  await assert.rejects(deleteUserData(db, { actorId: 'adm', userId: 'own', ownerEmail }, deps()), { code: 'failed-precondition' });
  await assert.rejects(deleteUserData(db, { actorId: 'adm', userId: 'a', ownerEmail }, { ...deps(), deleteLogin: async () => { throw new Error('x'); } }));
  assert.ok(await exists('users/a'));
});

test('exclusão avulsa em cascata e com validação', async () => {
  const remove = (collection, id) => deleteRecord(db, { actorId: 'adm', collection, id }, deps());
  await assert.rejects(remove('googleTokens', 't'), { code: 'invalid-argument' });
  await assert.rejects(remove('users', 'a'), { code: 'invalid-argument' });
  await assert.rejects(remove('availabilitySlots', 's'), { code: 'failed-precondition' });
  assert.equal((await remove('courses', 'c')).deleted, 3);
  await remove('bookings', 'b');
  assert.equal((await read('availabilitySlots/s')).status, 'available');
  await remove('teacherStudentRelationships', 'r');
  assert.equal((await read('users/a')).activeTeacherId, undefined);
  await remove('auditLogs', 'g');
  assert.equal(await exists('auditLogs/g'), false);
});

test('professor apaga só o próprio conteúdo, com os dependentes', async () => {
  const remove = (uid, collection, id) => deleteOwnContent(db, { uid, collection, id });
  await assert.rejects(remove('t2', 'courses', 'c'), { code: 'permission-denied' });
  await assert.rejects(remove('t2', 'modules', 'm'), { code: 'permission-denied' });
  await assert.rejects(remove('t', 'modules', 'nada'), { code: 'permission-denied' });
  await assert.rejects(remove('t', 'bookings', 'b'), { code: 'invalid-argument' });
  assert.equal((await remove('t', 'modules', 'm')).deleted, 2);
  assert.ok(await exists('courses/c'));
  await remove('t', 'courses', 'c');
  await submitAssessment(db, { studentId: 'a', assessmentId: 'q', answers: { 1: 'x' } });
  assert.equal((await remove('t', 'assessments', 'q')).deleted, 3);
  assert.equal(await exists('assessmentKeys/q'), false);
});

test('prova: nota calculada no servidor e só para aluno do professor', async () => {
  assert.equal((await submitAssessment(db, { studentId: 'a', assessmentId: 'q', answers: { 1: 'x' } })).score, 10);
  assert.equal((await submitAssessment(db, { studentId: 'a', assessmentId: 'q', answers: { 1: 'y' } })).score, 0);
  await assert.rejects(submitAssessment(db, { studentId: 'a', assessmentId: 'q', answers: {} }), { code: 'invalid-argument' });
  await assert.rejects(submitAssessment(db, { studentId: 't2', assessmentId: 'q', answers: { 1: 'x' } }), { code: 'permission-denied' });
});
