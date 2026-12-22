import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { bookLesson, cancelLesson, listOpenSlots, rescheduleLesson } from '../src/scheduling.js';
import { changeKind, syncBooking } from '../src/sync.js';
import { buildMime, eventIdFor, toAgendaEvent } from '../src/google.js';

// Banco próprio: rules.emulator.mjs roda em paralelo e limpa o dele.
const db = getFirestore(initializeApp({ projectId: 'demo-agenda' }));
const free = async () => [];
const at = (hours) => new Date(Date.now() + hours * 3600000).toISOString();
const slot = (start, end, extra = {}) => ({ teacherId: 't', startAt: at(start), endAt: at(end), timezone: 'America/Sao_Paulo', status: 'available', ...extra });
const read = async (path) => (await db.doc(path).get()).data();

beforeEach(async () => {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-agenda/databases/(default)/documents`, { method: 'DELETE' });
  await Promise.all([
    db.doc('users/t').set({ name: 'Téo', email: 't@example.com', role: 'teacher' }),
    ...['a', 'b', 'c', 'd'].map((id) => db.doc(`users/${id}`).set({ name: id, email: `${id}@example.com`, role: 'student', activeTeacherId: 't' })),
    db.doc('users/x').set({ name: 'x', role: 'student', activeTeacherId: 'other' }),
    db.doc('availabilitySlots/s1').set(slot(24, 25)),
    db.doc('availabilitySlots/s2').set(slot(24.5, 25.5)),
  ]);
});

test('alunos simultâneos: só um fica com o horário', async () => {
  const results = await Promise.allSettled(['a', 'b', 'c', 'd'].map((studentId) => bookLesson(db, { studentId, slotId: 's1' }, free)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  results.filter((r) => r.status === 'rejected').forEach((r) => assert.equal(r.reason.code, 'already-exists'));
  assert.equal((await db.collection('bookings').get()).size, 1);
  assert.equal((await read('availabilitySlots/s1')).status, 'booked');
});

test('horários sobrepostos reservados ao mesmo tempo: só um passa', async () => {
  const results = await Promise.allSettled([
    bookLesson(db, { studentId: 'a', slotId: 's1' }, free), bookLesson(db, { studentId: 'b', slotId: 's2' }, free),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
});

test('recusa aluno de outro professor, bloqueado, passado e ocupado no Google', async () => {
  await db.doc('availabilitySlots/old').set(slot(-2, -1));
  await db.doc('availabilitySlots/blk').set(slot(40, 41, { status: 'blocked' }));
  await assert.rejects(bookLesson(db, { studentId: 'x', slotId: 's1' }, free), { code: 'permission-denied' });
  await assert.rejects(bookLesson(db, { studentId: 'a', slotId: 'blk' }, free), { code: 'already-exists' });
  await assert.rejects(bookLesson(db, { studentId: 'a', slotId: 'old' }, free), { code: 'failed-precondition' });
  await assert.rejects(bookLesson(db, { studentId: 'a', slotId: 's1' }, async () => [slot(24, 25)]), { code: 'failed-precondition' });
});

test('lista esconde ocupados, e cancelar pelo aluno libera; pelo professor bloqueia', async () => {
  assert.equal((await listOpenSlots(db, 'b', free)).slots.length, 2);
  assert.equal((await listOpenSlots(db, 'b', async () => [slot(24, 24.2)])).slots.length, 1);
  const first = await bookLesson(db, { studentId: 'a', slotId: 's1' }, free);
  assert.equal((await listOpenSlots(db, 'b', free)).slots.length, 0);
  await assert.rejects(cancelLesson(db, { uid: 'b', bookingId: first.id }), { code: 'permission-denied' });
  await cancelLesson(db, { uid: 'a', bookingId: first.id });
  assert.equal((await read('availabilitySlots/s1')).status, 'available');
  const second = await bookLesson(db, { studentId: 'b', slotId: 's1' }, free);
  await cancelLesson(db, { uid: 't', bookingId: second.id });
  assert.equal((await read('availabilitySlots/s1')).status, 'blocked');
});

test('remarcar respeita conflitos e papel', async () => {
  await db.doc('availabilitySlots/s3').set(slot(48, 49));
  const a = await bookLesson(db, { studentId: 'a', slotId: 's1' }, free);
  await bookLesson(db, { studentId: 'b', slotId: 's3' }, free);
  await assert.rejects(rescheduleLesson(db, { uid: 't', bookingId: a.id, startAt: at(48.5) }), { code: 'already-exists' });
  await assert.rejects(rescheduleLesson(db, { uid: 'a', bookingId: a.id, startAt: at(72) }), { code: 'permission-denied' });
  await rescheduleLesson(db, { uid: 't', bookingId: a.id, startAt: at(72) });
  assert.ok((await read(`bookings/${a.id}`)).rescheduledAt);
});

test('sincronização envia um e-mail a cada um, sem repetir, e registra falhas', async () => {
  const booking = await bookLesson(db, { studentId: 'a', slotId: 's1' }, free);
  const sent = [];
  const google = {
    getToken: async () => 'tok', deleteEvent: async () => {},
    saveEvent: async () => ({ id: 'ev', hangoutLink: 'https://meet.google.com/abc' }),
    sendEmail: async (_t, message) => { sent.push(message); },
  };
  await syncBooking(db, booking, 'created', google);
  await syncBooking(db, booking, 'created', google);
  assert.deepEqual(sent.map((m) => m.to).sort(), ['a@example.com', 't@example.com']);
  assert.match(sent[0].text, /https:\/\/meet\.google\.com\/abc/);
  const saved = await read(`bookings/${booking.id}`);
  assert.deepEqual([saved.calendarSyncStatus, saved.emailStatus, saved.googleCalendarEventId], ['synced', 'sent', 'ev']);
  assert.equal(changeKind(booking, saved), null);

  const broken = { ...google, sendEmail: async () => { throw new Error('x'); } };
  assert.equal((await syncBooking(db, booking, 'cancelled', broken)).emailStatus, 'failed');
  await syncBooking(db, booking, 'cancelled', google);
  assert.equal(sent.length, 4);
  assert.equal((await syncBooking(db, booking, 'created', { ...google, getToken: async () => null })).calendarSyncStatus, 'not_connected');

  sent.length = 0;
  const other = await bookLesson(db, { studentId: 'b', slotId: 's2' }, free).catch(() => null);
  assert.equal(other, null);
  const viaSchool = await syncBooking(db, { ...booking, startAt: at(90) }, 'created', { ...google, getToken: async () => null, getMailToken: async () => 'escola' });
  assert.deepEqual([viaSchool.calendarSyncStatus, viaSchool.emailStatus, sent.length], ['not_connected', 'sent', 2]);
});

test('formatos do Google', () => {
  assert.match(eventIdFor('AbC'), /^[a-v0-9]{5,}$/);
  const mime = buildMime({ to: 'a@b.com', subject: 'Olá\r\nBcc: z@z.com', text: 'ç' });
  assert.ok(!/^Bcc:/m.test(mime));
  assert.throws(() => buildMime({ to: 'a@b.com\r\nBcc: z@z.com', subject: '', text: '' }));
  const allDay = toAgendaEvent({ id: '1', start: { date: '2027-01-10' }, end: { date: '2027-01-11' } });
  assert.deepEqual([allDay.startAt, allDay.allDay, allDay.busy], ['2027-01-10T03:00:00.000Z', true, true]);
});
