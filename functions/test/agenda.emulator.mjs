import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { bookLesson, cancelLesson, listOpenSlots, reopenLesson, rescheduleLesson } from '../src/scheduling.js';
import { applyZoomRoom, changeKind, syncBooking } from '../src/sync.js';
import { buildMime, eventIdFor, saveEvent, toAgendaEvent } from '../src/google.js';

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

test('desfazer "feita" devolve a aula à agenda; aluno não pode, e conflito impede', async () => {
  const a = await bookLesson(db, { studentId: 'a', slotId: 's1' }, free);
  await assert.rejects(reopenLesson(db, { uid: 't', bookingId: a.id }), { code: 'failed-precondition' });
  await db.doc(`bookings/${a.id}`).update({ status: 'completed' });
  await assert.rejects(reopenLesson(db, { uid: 'a', bookingId: a.id }), { code: 'permission-denied' });
  await assert.rejects(cancelLesson(db, { uid: 'a', bookingId: a.id }), { code: 'failed-precondition' });
  await assert.rejects(rescheduleLesson(db, { uid: 't', bookingId: a.id, startAt: at(72) }), { code: 'failed-precondition' });
  const done = await read(`bookings/${a.id}`);
  await reopenLesson(db, { uid: 't', bookingId: a.id });
  const reopened = await read(`bookings/${a.id}`);
  assert.equal(reopened.status, 'confirmed');
  assert.equal(changeKind(done, reopened), null);

  await db.doc(`bookings/${a.id}`).update({ status: 'completed' });
  const b = await bookLesson(db, { studentId: 'b', slotId: 's2' }, free);
  await assert.rejects(reopenLesson(db, { uid: 't', bookingId: a.id }), { code: 'already-exists' });
  await cancelLesson(db, { uid: 't', bookingId: b.id });
  // O professor também pode trocar "feita" por "cancelada".
  await cancelLesson(db, { uid: 't', bookingId: a.id });
  assert.equal((await read(`bookings/${a.id}`)).status, 'cancelled');
  assert.equal((await read('availabilitySlots/s1')).status, 'blocked');

  await db.doc('bookings/past').set({ ...a, id: 'past', status: 'completed', startAt: at(-3), endAt: at(-2) });
  await assert.rejects(reopenLesson(db, { uid: 't', bookingId: 'past' }), { code: 'failed-precondition' });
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

test('sala Zoom salva depois troca o Meet das aulas futuras e avisa só o aluno, uma vez', async () => {
  const booking = await bookLesson(db, { studentId: 'a', slotId: 's1' }, free);
  await db.doc('bookings/past').set({ ...booking, id: 'past', startAt: at(-3), endAt: at(-2), meetUrl: 'https://meet.google.com/old' });
  await db.doc('bookings/gone').set({ ...booking, id: 'gone', status: 'cancelled' });
  await db.doc('bookings/other').set({ ...booking, id: 'other', teacherId: 'other' });
  await db.doc(`bookings/${booking.id}`).update({ meetUrl: 'https://meet.google.com/abc' });
  const sent = [];
  const events = [];
  const google = {
    getToken: async () => 'tok', saveEvent: async (_t, b) => { events.push(b); return { id: 'ev', hangoutLink: 'https://meet.google.com/abc' }; },
    sendEmail: async (_t, message) => { sent.push(message); },
  };
  const room = { userId: 't', provider: 'zoom', status: 'connected', meetingUrl: 'https://zoom.us/j/1', externalAccountId: '1', zoomStartUrl: 'zoommtg://1' };
  assert.equal(await applyZoomRoom(db, { ...room, provider: 'google_calendar' }, google, 'e0'), 0);
  assert.equal(await applyZoomRoom(db, undefined, google, 'e0'), 0);
  assert.equal(await applyZoomRoom(db, room, google, 'e1'), 1);
  assert.equal(await applyZoomRoom(db, room, google, 'e1'), 0);
  const saved = await read(`bookings/${booking.id}`);
  assert.deepEqual([saved.zoomJoinUrl, saved.meetUrl, saved.calendarSyncStatus], ['https://zoom.us/j/1', null, 'synced']);
  assert.equal(changeKind(booking, saved), null);
  assert.deepEqual([events.length, sent.map((m) => m.to)], [1, ['a@example.com']]);
  assert.match(sent[0].text, /https:\/\/zoom\.us\/j\/1/);
  assert.equal((await read('bookings/past')).meetUrl, 'https://meet.google.com/old');
  assert.equal((await read('bookings/gone')).zoomJoinUrl, null);
  assert.equal((await read('bookings/other')).zoomJoinUrl, null);
  // Mudar só o ID não avisa ninguém; trocar o link avisa de novo.
  assert.equal(await applyZoomRoom(db, { ...room, externalAccountId: '2' }, google, 'e2'), 1);
  assert.equal(sent.length, 1);
  await applyZoomRoom(db, { ...room, meetingUrl: 'https://zoom.us/j/3' }, google, 'e3');
  assert.equal(sent.length, 2);
});

test('evento com Zoom leva o link no local e fica sem Meet', async () => {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => { calls.push({ url: String(url), method: options.method, body: JSON.parse(options.body) }); return new Response('{"id":"ev"}'); };
  try {
    const base = { id: 'b1', startAt: at(1), endAt: at(2), timezone: 'America/Sao_Paulo' };
    await saveEvent('tok', { ...base, zoomJoinUrl: 'https://zoom.us/j/1' }, {}, {});
    await saveEvent('tok', { ...base, zoomJoinUrl: 'https://zoom.us/j/1', googleCalendarEventId: 'ev' }, {}, {});
    await saveEvent('tok', base, {}, {});
    await saveEvent('tok', { ...base, googleCalendarEventId: 'ev' }, {}, {});
  } finally { globalThis.fetch = realFetch; }
  const [create, update, meet, meetUpdate] = calls;
  assert.deepEqual([create.method, create.body.location, create.body.conferenceData], ['POST', 'https://zoom.us/j/1', undefined]);
  assert.deepEqual([update.method, update.body.location, update.body.conferenceData], ['PATCH', 'https://zoom.us/j/1', null]);
  assert.match(update.url, /conferenceDataVersion=1/);
  assert.equal(meet.body.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
  assert.ok(!('conferenceData' in meetUpdate.body));
});

test('formatos do Google', () => {
  assert.match(eventIdFor('AbC'), /^[a-v0-9]{5,}$/);
  const mime = buildMime({ to: 'a@b.com', subject: 'Olá\r\nBcc: z@z.com', text: 'ç' });
  assert.ok(!/^Bcc:/m.test(mime));
  assert.throws(() => buildMime({ to: 'a@b.com\r\nBcc: z@z.com', subject: '', text: '' }));
  const allDay = toAgendaEvent({ id: '1', start: { date: '2027-01-10' }, end: { date: '2027-01-11' } });
  assert.deepEqual([allDay.startAt, allDay.allDay, allDay.busy], ['2027-01-10T03:00:00.000Z', true, true]);
});
