import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { inviteStudent, linkEmail, listTeachers, requestTeacher, respondLink } from '../src/links.js';

const db = getFirestore(initializeApp({ projectId: 'demo-links' }));
const read = async (path) => (await db.doc(path).get()).data();
const respond = (uid, request, action) => respondLink(db, { uid, id: request.id, action });
const activeLinks = async () => (await db.collection('teacherStudentRelationships').where('status', '==', 'active').get()).docs.map((d) => d.data().teacherId);

beforeEach(async () => {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-links/databases/(default)/documents`, { method: 'DELETE' });
  const seed = {
    'users/t1': { role: 'teacher', name: 'T1', email: 't1@e.com' }, 'users/t2': { role: 'teacher', name: 'T2', email: 't2@e.com' },
    'users/off': { role: 'teacher', name: 'Off', status: 'suspended' }, 'users/full': { role: 'teacher', name: 'Full' },
    'teacherProfiles/full': { isAcceptingStudents: false }, 'users/adm': { role: 'admin', name: 'Adm' },
    'users/a': { role: 'student', name: 'Ana', email: 'ana@e.com' }, 'users/b': { role: 'student', name: 'Bia', email: 'bia@e.com' },
  };
  await Promise.all(Object.entries(seed).map(([path, data]) => db.doc(path).set(data)));
});

test('aluno pede e o professor aceita; só o professor certo pode responder', async () => {
  const request = await requestTeacher(db, { studentId: 'a', teacherId: 't1' });
  await assert.rejects(requestTeacher(db, { studentId: 'a', teacherId: 't1' }), { code: 'already-exists' });
  for (const uid of ['a', 'b', 't2']) await assert.rejects(respond(uid, request, 'accept'), { code: 'permission-denied' });
  await respond('t1', request, 'accept');
  assert.equal((await read('users/a')).activeTeacherId, 't1');
  assert.deepEqual(await activeLinks(), ['t1']);
  await assert.rejects(respond('t1', request, 'decline'), { code: 'failed-precondition' });
});

test('professor convida e o aluno aceita ou recusa', async () => {
  const invite = await inviteStudent(db, { teacherId: 't1', email: ' ANA@e.com ' });
  assert.equal(invite.studentId, null);
  await assert.rejects(respond('t1', invite, 'accept'), { code: 'permission-denied' });
  await assert.rejects(respond('b', invite, 'accept'), { code: 'permission-denied' });
  await respond('a', invite, 'decline');
  assert.equal((await read('users/a')).activeTeacherId, undefined);
  await respond('a', await inviteStudent(db, { teacherId: 't1', email: 'ana@e.com' }), 'accept');
  assert.equal((await read('users/a')).activeTeacherId, 't1');
});

test('convite para quem ainda não tem conta vale depois do cadastro', async () => {
  const invite = await inviteStudent(db, { teacherId: 't1', email: 'novo@e.com' });
  await assert.rejects(respond('adm', invite, 'accept'), { code: 'failed-precondition' });
  await db.doc('users/n').set({ role: 'student', name: 'Novo', email: 'novo@e.com' });
  await respond('n', invite, 'accept');
  assert.equal((await read('users/n')).activeTeacherId, 't1');
});

test('trocar de professor encerra o vínculo anterior e os outros pedidos', async () => {
  const [one, two] = [await requestTeacher(db, { studentId: 'a', teacherId: 't1' }), await requestTeacher(db, { studentId: 'a', teacherId: 't2' })];
  const results = await Promise.allSettled([respond('t1', one, 'accept'), respond('t2', two, 'accept')]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await activeLinks()).length, 1);
  const other = (await activeLinks())[0] === 't1' ? 't2' : 't1';
  await respond(other, await requestTeacher(db, { studentId: 'a', teacherId: other }), 'accept');
  assert.deepEqual(await activeLinks(), [other]);
});

test('administrador responde por qualquer um; quem enviou cancela; validações', async () => {
  await respond('adm', await requestTeacher(db, { studentId: 'a', teacherId: 't1' }), 'accept');
  await respond('b', await requestTeacher(db, { studentId: 'b', teacherId: 't1' }), 'cancel');
  await assert.rejects(requestTeacher(db, { studentId: 'b', teacherId: 'off' }), { code: 'failed-precondition' });
  await assert.rejects(requestTeacher(db, { studentId: 'b', teacherId: 'full' }), { code: 'failed-precondition' });
  await assert.rejects(inviteStudent(db, { teacherId: 'a', email: 'x@e.com' }), { code: 'permission-denied' });
  await assert.rejects(inviteStudent(db, { teacherId: 't1', email: 't2@e.com' }), { code: 'failed-precondition' });
  await assert.rejects(inviteStudent(db, { teacherId: 't1', email: 'x' }), { code: 'invalid-argument' });
  assert.deepEqual((await listTeachers(db)).map((t) => t.name), ['T1', 'T2']);
});

test('e-mail vai para o lado que precisa agir ou saber', () => {
  const base = { studentEmail: 'ana@e.com', studentName: 'Ana', teacherName: 'T1', message: '' };
  const to = (initiatedBy, status) => linkEmail({ ...base, initiatedBy, status }, 't1@e.com', 'u')?.to;
  assert.deepEqual([to('student', 'pending'), to('student', 'declined'), to('teacher', 'pending'), to('teacher', 'declined'), to('teacher', 'accepted')],
    ['t1@e.com', 'ana@e.com', 'ana@e.com', 't1@e.com', undefined]);
});

test('aluno administrador tem professor; professor administrador aparece na lista', async () => {
  await db.doc('users/as').set({ role: 'admin', adminProfile: 'student', name: 'AS', email: 'as@e.com' });
  await db.doc('users/at').set({ role: 'admin', adminProfile: 'teacher', name: 'AT', email: 'at@e.com' });
  await db.doc('teacherProfiles/as').set({ isAcceptingStudents: true });
  const ids = (await listTeachers(db)).map((teacher) => teacher.id);
  assert.ok(ids.includes('at') && !ids.includes('as'));
  await assert.rejects(requestTeacher(db, { studentId: 'at', teacherId: 't1' }), { code: 'permission-denied' });
  await assert.rejects(requestTeacher(db, { studentId: 'a', teacherId: 'as' }), { code: 'failed-precondition' });
  await assert.rejects(inviteStudent(db, { teacherId: 't1', email: 'at@e.com' }), { code: 'failed-precondition' });
  await respond('at', await requestTeacher(db, { studentId: 'as', teacherId: 'at' }), 'accept');
  assert.equal((await read('users/as')).activeTeacherId, 'at');
  await respond('as', await inviteStudent(db, { teacherId: 't1', email: 'as@e.com' }), 'accept');
  assert.equal((await read('users/as')).activeTeacherId, 't1');
});
