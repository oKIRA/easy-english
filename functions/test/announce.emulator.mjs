import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { announce, describeEvent } from '../src/announce.js';

const db = getFirestore(initializeApp({ projectId: 'demo-announce' }));
let sent; let n = 0;
const mail = { getMailToken: async () => 'tok', sendEmail: async (_t, m) => { sent.push(m); } };
const fire = (collection, before, after, eventId = `e${n += 1}`, m = mail) => announce(db, { collection, before, after, eventId, appUrl: 'u' }, m);
const to = () => sent.map((m) => m.to).sort();
const soon = new Date(Date.now() + 86400000).toISOString();

beforeEach(async () => {
  sent = [];
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-announce/databases/(default)/documents`, { method: 'DELETE' });
  const seed = {
    'users/t': { name: 'Téo', email: 't@e.com' }, 'users/a': { name: 'Ana', email: 'a@e.com', activeTeacherId: 't' },
    'users/b': { name: 'Bia', email: 'b@e.com', activeTeacherId: 't' }, 'users/s': { email: 's@e.com', activeTeacherId: 't', status: 'suspended' },
    'users/x': { email: 'x@e.com', activeTeacherId: 'other' }, 'courses/pub': { status: 'published' }, 'courses/draft': { status: 'draft' },
  };
  await Promise.all(Object.entries(seed).map(([path, data]) => db.doc(path).set(data)));
});

test('publicações para a turma chegam só aos alunos ativos do professor', async () => {
  for (const collection of ['courses', 'learningAssets', 'assessments']) {
    sent = [];
    await fire(collection, { teacherId: 't', status: 'draft' }, { teacherId: 't', status: 'published', title: 'X' });
    assert.deepEqual(to(), ['a@e.com', 'b@e.com'], collection);
  }
  sent = [];
  await fire('lessons', undefined, { teacherId: 't', courseId: 'draft', status: 'published', title: 'L' });
  assert.deepEqual(to(), []);
  await fire('lessons', undefined, { teacherId: 't', courseId: 'pub', status: 'published', title: 'L' });
  assert.deepEqual(to(), ['a@e.com', 'b@e.com']);
});

test('envio individual chega só ao aluno; resposta ao professor; nota ao aluno', async () => {
  const pair = { teacherId: 't', studentId: 'a' };
  await fire('studentMaterials', undefined, { ...pair, title: 'M' });
  await fire('studentFeedback', undefined, { ...pair, content: 'segredo' });
  assert.deepEqual(to(), ['a@e.com', 'a@e.com']);
  assert.ok(!sent.some((m) => m.text.includes('segredo')));
  sent = [];
  const answer = { ...pair, createdAt: 1, score: 5, maxScore: 10, status: 'graded', gradedAt: '1' };
  await fire('assessmentResults', undefined, answer);
  assert.deepEqual(to(), ['t@e.com']);
  sent = [];
  await fire('assessmentResults', answer, { ...answer, score: 9, gradedAt: '2' });
  assert.deepEqual(to(), ['a@e.com']);
});

test('pergunta avisa o professor; resposta avisa o aluno', async () => {
  const question = { teacherId: 't', studentId: 'a', title: 'Verbos', question: 'segredo', status: 'open' };
  await fire('studentQuestions', undefined, question);
  assert.deepEqual(to(), ['t@e.com']);
  assert.ok(sent[0].text.includes('Ana') && !sent[0].text.includes('segredo'));
  sent = [];
  await fire('studentQuestions', question, { ...question, status: 'answered', answer: 'ok' });
  assert.deepEqual(to(), ['a@e.com']);
});

test('dashboard avisa o aluno e as marcações avisam o professor', async () => {
  await fire('studentDashboards', undefined, { teacherId: 't', studentId: 'a' });
  assert.deepEqual(to(), ['a@e.com']);
  sent = [];
  await fire('studentProgress', { studentId: 'a', done: { 1: 'x' } }, { studentId: 'a', done: {} });
  assert.deepEqual(to(), []);
  await fire('studentProgress', undefined, { studentId: 'a', done: { 1: 'x' } });
  assert.deepEqual(to(), ['t@e.com']);
});

test('vínculo e desvínculo avisam os dois, inclusive quando o registro é apagado', async () => {
  const link = { teacherId: 't', studentId: 'a', status: 'active' };
  for (const [before, after] of [[undefined, link], [link, { ...link, status: 'ended' }], [link, undefined]]) {
    sent = [];
    await fire('teacherStudentRelationships', before, after);
    assert.deepEqual(to(), ['a@e.com', 't@e.com']);
  }
});

test('muitos horários geram um aviso só, sem repetir evento e sem avisar bloqueio', async () => {
  const slot = { teacherId: 't', status: 'available', startAt: soon };
  await Promise.all(Array.from({ length: 8 }, () => fire('availabilitySlots', undefined, slot)));
  // Até 4: a virada da janela de 30 minutos pode cair no meio do teste.
  assert.ok(sent.length >= 2 && sent.length <= 4 && new Set(to()).size === 2, String(sent.length));
  assert.equal(describeEvent('availabilitySlots', { ...slot, status: 'booked' }, slot), null);
  assert.equal(describeEvent('availabilitySlots', slot, { ...slot, status: 'blocked' }), null);
  sent = [];
  const course = { teacherId: 't', status: 'published' };
  await fire('courses', undefined, course, 'same');
  await fire('courses', undefined, course, 'same');
  assert.equal(sent.length, 2);
});

test('aula concluída avisa; falha permite nova tentativa; sem remetente é registrado', async () => {
  const booking = { teacherId: 't', studentId: 'a', status: 'confirmed' };
  await fire('bookings', booking, { ...booking, status: 'completed' });
  assert.deepEqual(to(), ['a@e.com']);
  const bad = { ...mail, sendEmail: async () => { throw new Error('x'); } };
  const course = { teacherId: 't', status: 'published' };
  assert.deepEqual(await fire('courses', undefined, course, 'retry', bad), { sent: 0, failed: 2 });
  assert.deepEqual(await fire('courses', undefined, course, 'retry'), { sent: 2, failed: 0 });
  assert.equal((await fire('courses', undefined, course, 'none', { ...mail, getMailToken: async () => null })).failed, 2);
});
