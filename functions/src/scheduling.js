import { FieldValue } from 'firebase-admin/firestore';

/** Erro de regra de negócio; `code` usa os códigos das callable functions. */
export class AgendaError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const ms = (iso) => new Date(iso).getTime();
export const overlaps = (a, b) => ms(a.startAt) < ms(b.endAt) && ms(b.startAt) < ms(a.endAt);
const isOpen = (booking) => booking.status === 'confirmed' || booking.status === 'pending';

export const openBookingsQuery = (db, teacherId) =>
  db.collection('bookings').where('teacherId', '==', teacherId).where('status', 'in', ['confirmed', 'pending']);

function writeAudit(tx, db, { booking, actorId, actorName, action }) {
  tx.set(db.collection('auditLogs').doc(), {
    actorId, actorName, action,
    entityType: 'bookings',
    entityId: booking.id,
    metadata: { teacherId: booking.teacherId, studentId: booking.studentId, startAt: booking.startAt },
    createdAt: new Date().toISOString(),
  });
}

export async function listOpenSlots(db, studentId, getBusy) {
  const student = (await db.doc(`users/${studentId}`).get()).data();
  const teacherId = student?.activeTeacherId;
  if (!teacherId) return { teacherId: '', teacherName: '', slots: [] };

  const [teacher, slotSnap, bookingSnap] = await Promise.all([
    db.doc(`users/${teacherId}`).get(),
    db.collection('availabilitySlots').where('teacherId', '==', teacherId).where('status', '==', 'available').get(),
    openBookingsQuery(db, teacherId).get(),
  ]);
  const bookings = bookingSnap.docs.map((d) => d.data());
  let slots = slotSnap.docs
    .map((d) => {
      const { startAt, endAt, timezone } = d.data();
      return { id: d.id, teacherId, startAt, endAt, timezone, status: 'available' };
    })
    .filter((slot) => ms(slot.startAt) > Date.now() && !bookings.some((b) => overlaps(slot, b)))
    .sort((a, b) => ms(a.startAt) - ms(b.startAt));

  if (slots.length) {
    const endAt = new Date(Math.max(...slots.map((s) => ms(s.endAt)))).toISOString();
    const busy = await getBusy(teacherId, slots[0].startAt, endAt);
    slots = slots.filter((slot) => !busy.some((b) => overlaps(slot, b)));
  }
  return { teacherId, teacherName: teacher.data()?.name || '', slots };
}

/** Reserva atômica: somente um aluno consegue ficar com cada horário. */
export async function bookLesson(db, { studentId, slotId, notes = '' }, getBusy) {
  const slotRef = db.doc(`availabilitySlots/${slotId}`);
  const preview = (await slotRef.get()).data();
  if (!preview) throw new AgendaError('not-found', 'Este horário não existe mais.');
  const student = (await db.doc(`users/${studentId}`).get()).data();
  if (!student || student.activeTeacherId !== preview.teacherId) {
    throw new AgendaError('permission-denied', 'Você só pode agendar aulas com o seu professor.');
  }
  const busy = await getBusy(preview.teacherId, preview.startAt, preview.endAt);
  if (busy.some((b) => overlaps(preview, b))) {
    throw new AgendaError('failed-precondition', 'O professor tem outro compromisso neste horário. Escolha outro.');
  }

  const bookingRef = db.collection('bookings').doc();
  return db.runTransaction(async (tx) => {
    const [slotSnap, studentSnap] = await Promise.all([tx.get(slotRef), tx.get(db.doc(`users/${studentId}`))]);
    const slot = slotSnap.data();
    if (!slot || slot.status !== 'available') {
      throw new AgendaError('already-exists', 'Este horário acabou de ser reservado ou bloqueado. Escolha outro.');
    }
    if (ms(slot.startAt) <= Date.now()) {
      throw new AgendaError('failed-precondition', 'Este horário já passou.');
    }
    const teacherId = slot.teacherId;
    if (studentSnap.data()?.activeTeacherId !== teacherId) {
      throw new AgendaError('permission-denied', 'Você só pode agendar aulas com o seu professor.');
    }
    const [open, relationships, zoomSnap] = await Promise.all([
      tx.get(openBookingsQuery(db, teacherId)),
      tx.get(db.collection('teacherStudentRelationships')
        .where('studentId', '==', studentId).where('teacherId', '==', teacherId).where('status', '==', 'active')),
      tx.get(db.doc(`integrationConnections/${teacherId}-zoom`)),
    ]);
    if (open.docs.some((d) => overlaps(slot, d.data()))) {
      throw new AgendaError('already-exists', 'O professor já tem uma aula neste horário. Escolha outro.');
    }
    const zoom = zoomSnap.data()?.status === 'connected' ? zoomSnap.data() : null;
    const booking = {
      id: bookingRef.id,
      slotId,
      studentId,
      teacherId,
      relationshipId: relationships.docs[0]?.id || '',
      startAt: slot.startAt,
      endAt: slot.endAt,
      timezone: slot.timezone || 'America/Sao_Paulo',
      status: 'confirmed',
      zoomMeetingId: zoom?.externalAccountId || null,
      zoomJoinUrl: zoom?.meetingUrl || null,
      zoomStartUrl: zoom?.zoomStartUrl || null,
      meetUrl: null,
      calendarSyncStatus: 'pending',
      emailStatus: 'pending',
      notes: String(notes).slice(0, 2000),
      idempotencyKey: `${slotId}-${bookingRef.id}`,
    };
    const stamps = { createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() };
    tx.create(bookingRef, { ...booking, ...stamps });
    tx.update(slotRef, { status: 'booked', bookingId: booking.id, updatedAt: FieldValue.serverTimestamp() });
    writeAudit(tx, db, {
      booking, actorId: studentId, actorName: studentSnap.data()?.name || 'Aluno',
      action: 'BOOK_LESSON_CONFIRMED',
    });
    return booking;
  });
}

async function readOpenBooking(tx, db, uid, bookingId, { allowStudent, allowDone = false }) {
  const [bookingSnap, actorSnap] = await Promise.all([
    tx.get(db.doc(`bookings/${bookingId}`)), tx.get(db.doc(`users/${uid}`)),
  ]);
  const booking = bookingSnap.data();
  const actor = actorSnap.data();
  const allowed = booking && (booking.teacherId === uid || actor?.role === 'admin'
    || (allowStudent && booking.studentId === uid));
  if (!allowed) throw new AgendaError('permission-denied', 'Você não pode alterar esta aula.');
  // Só o professor mexe em aula já marcada como feita.
  const undoable = allowDone && booking.status === 'completed' && booking.studentId !== uid;
  if (!isOpen(booking) && !undoable) throw new AgendaError('failed-precondition', 'Esta aula já foi cancelada ou concluída.');
  // Reservas antigas não têm slotId.
  const slotSnap = booking.slotId ? await tx.get(db.doc(`availabilitySlots/${booking.slotId}`)) : null;
  const ownsSlot = slotSnap?.exists && slotSnap.data().bookingId === bookingId;
  return { booking: { ...booking, id: bookingId }, actor, slotRef: ownsSlot ? slotSnap.ref : null };
}

/** Aluno cancela: horário volta a ficar livre. Professor cancela: horário fica bloqueado. */
export async function cancelLesson(db, { uid, bookingId }) {
  return db.runTransaction(async (tx) => {
    const { booking, actor, slotRef } = await readOpenBooking(tx, db, uid, bookingId, { allowStudent: true, allowDone: true });
    const byStudent = booking.studentId === uid;
    tx.update(db.doc(`bookings/${bookingId}`), {
      status: 'cancelled', cancelledBy: uid, calendarSyncStatus: 'pending', emailStatus: 'pending',
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (slotRef) {
      tx.update(slotRef, {
        status: byStudent ? 'available' : 'blocked', bookingId: null, updatedAt: FieldValue.serverTimestamp(),
      });
    }
    writeAudit(tx, db, {
      booking, actorId: uid, actorName: actor?.name || '',
      action: 'BOOKING_CANCELLED',
    });
    return { status: 'cancelled' };
  });
}

/** Desfaz "aula feita" marcada por engano: a aula volta para a agenda. */
export async function reopenLesson(db, { uid, bookingId }) {
  return db.runTransaction(async (tx) => {
    const { booking, actor } = await readOpenBooking(tx, db, uid, bookingId, { allowStudent: false, allowDone: true });
    if (isOpen(booking)) throw new AgendaError('failed-precondition', 'Esta aula já está na agenda.');
    if (ms(booking.endAt) <= Date.now()) {
      throw new AgendaError('failed-precondition', 'O horário desta aula já passou, então ela continua como feita.');
    }
    const open = await tx.get(openBookingsQuery(db, booking.teacherId));
    if (open.docs.some((d) => overlaps(booking, d.data()))) {
      throw new AgendaError('already-exists', 'Já existe outra aula neste horário.');
    }
    tx.update(db.doc(`bookings/${bookingId}`), { status: 'confirmed', updatedAt: FieldValue.serverTimestamp() });
    writeAudit(tx, db, {
      booking, actorId: uid, actorName: actor?.name || '',
      action: 'BOOKING_REOPENED',
    });
    return { ...booking, status: 'confirmed' };
  });
}

export async function rescheduleLesson(db, { uid, bookingId, startAt }) {
  if (Number.isNaN(ms(startAt)) || ms(startAt) <= Date.now()) {
    throw new AgendaError('invalid-argument', 'Escolha uma data e um horário futuros.');
  }
  return db.runTransaction(async (tx) => {
    const { booking, actor, slotRef } = await readOpenBooking(tx, db, uid, bookingId, { allowStudent: false });
    const next = {
      startAt: new Date(startAt).toISOString(),
      endAt: new Date(ms(startAt) + ms(booking.endAt) - ms(booking.startAt)).toISOString(),
    };
    const open = await tx.get(openBookingsQuery(db, booking.teacherId));
    if (open.docs.some((d) => d.id !== bookingId && overlaps(next, d.data()))) {
      throw new AgendaError('already-exists', 'Já existe outra aula neste horário.');
    }
    tx.update(db.doc(`bookings/${bookingId}`), {
      ...next, slotId: null, rescheduledFromAt: booking.startAt, rescheduledAt: new Date().toISOString(),
      calendarSyncStatus: 'pending', emailStatus: 'pending', updatedAt: FieldValue.serverTimestamp(),
    });
    if (slotRef) tx.update(slotRef, { status: 'blocked', bookingId: null, updatedAt: FieldValue.serverTimestamp() });
    writeAudit(tx, db, {
      booking: { ...booking, ...next }, actorId: uid, actorName: actor?.name || '',
      action: 'BOOKING_RESCHEDULED',
    });
    return next;
  });
}
