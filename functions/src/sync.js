import { FieldValue } from 'firebase-admin/firestore';
import { openBookingsQuery } from './scheduling.js';

/** Qual aviso uma alteração da reserva exige; null evita que as gravações da própria sincronização a reiniciem. */
export function changeKind(before, after) {
  if (!after) return null;
  if (!before) return after.status === 'confirmed' || after.status === 'pending' ? 'created' : null;
  if (after.status === 'cancelled') return before.status === 'cancelled' ? null : 'cancelled';
  return before.startAt !== after.startAt || before.endAt !== after.endAt ? 'rescheduled' : null;
}

export const pendingKind = (booking) => {
  if (booking.status === 'cancelled') return 'cancelled';
  return booking.rescheduledAt ? 'rescheduled' : 'created';
};

const TITLES = {
  created: 'Aula confirmada', rescheduled: 'Aula remarcada', cancelled: 'Aula cancelada', room: 'Novo link da aula',
};

export function buildMessage(kind, role, booking, teacher, student) {
  const timeZone = booking.timezone || 'America/Sao_Paulo';
  const day = new Date(booking.startAt).toLocaleDateString('pt-BR', { timeZone, dateStyle: 'full' });
  const time = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit' });
  const me = role === 'teacher' ? teacher : student;
  const other = role === 'teacher' ? `Aluno: ${student.name || ''}` : `Professor: ${teacher.name || ''}`;
  const room = booking.zoomJoinUrl || booking.meetUrl;
  return {
    to: me.email,
    subject: `${TITLES[kind]}: ${day}, às ${time(booking.startAt)}`,
    text: [
      `Olá, ${me.name || ''}!`, '',
      { created: 'Sua aula de inglês foi agendada.', rescheduled: 'Sua aula de inglês mudou de horário.',
        cancelled: 'Esta aula de inglês foi cancelada.',
        room: 'O link da sua aula de inglês mudou. Use o link abaixo e desconsidere o anterior.' }[kind],
      '', `Data: ${day}`, `Horário: ${time(booking.startAt)} às ${time(booking.endAt)} (${timeZone})`, other,
      ...(kind !== 'cancelled' && room ? [`Link da aula: ${room}`] : []),
      '', 'Easy English',
    ].join('\n'),
  };
}

/**
 * Leva a reserva ao Google Agenda e envia os e-mails.
 * google = { getToken(teacherId) -> token|null, getMailToken(teacherId) -> token|null, saveEvent, deleteEvent, sendEmail }
 * O e-mail pode sair por outra conta (getMailToken) quando o professor não conectou o Google.
 * noticeId identifica o aviso: o mesmo aviso nunca é enviado duas vezes.
 */
export async function syncBooking(db, booking, kind, google, noticeId = kind) {
  const ref = db.doc(`bookings/${booking.id}`);
  const token = await google.getToken(booking.teacherId);
  const mailToken = token || await google.getMailToken?.(booking.teacherId);
  if (!mailToken) {
    await ref.update({ calendarSyncStatus: 'not_connected', emailStatus: 'not_connected' });
    return { calendarSyncStatus: 'not_connected', emailStatus: 'not_connected' };
  }
  const [teacherSnap, studentSnap] = await Promise.all([
    db.doc(`users/${booking.teacherId}`).get(), db.doc(`users/${booking.studentId}`).get(),
  ]);
  const teacher = teacherSnap.data() || {};
  const student = studentSnap.data() || {};
  const result = { calendarSyncStatus: token ? 'synced' : 'not_connected', emailStatus: 'sent' };
  let current = booking;

  try {
    if (!token) {
      // Sem conta do professor não há agenda para atualizar.
    } else if (kind === 'cancelled') {
      await google.deleteEvent(token, booking);
    } else {
      const event = await google.saveEvent(token, booking, teacher, student);
      result.googleCalendarEventId = event.id;
      result.meetUrl = booking.zoomJoinUrl ? null : event.hangoutLink || booking.meetUrl || null;
      current = { ...booking, meetUrl: result.meetUrl };
    }
  } catch (error) {
    console.error('Calendar sync failed', booking.id, error.message);
    result.calendarSyncStatus = 'failed';
  }

  // Foi o próprio professor quem trocou a sala; só o aluno precisa saber.
  const recipients = kind === 'room' ? ['student'] : ['teacher', 'student'];
  await Promise.all(recipients.map(async (role) => {
    // create() falha se este aviso já foi enviado: gatilhos podem disparar mais de uma vez.
    const delivery = db.doc(`emailDeliveries/${booking.id}-${noticeId}-${new Date(booking.startAt).getTime()}-${role}`);
    try {
      await delivery.create({ createdAt: FieldValue.serverTimestamp() });
    } catch (error) {
      if (error.code === 6) return;
      throw error;
    }
    try {
      await google.sendEmail(mailToken, buildMessage(kind, role, current, teacher, student));
    } catch (error) {
      console.error('Email failed', booking.id, role, error.message);
      result.emailStatus = 'failed';
      await delivery.delete();
    }
  }));

  await ref.update(result);
  return result;
}

/** Leva a sala Zoom recém-salva às aulas futuras já marcadas, que podem ter link do Meet ou de outra sala. */
export async function applyZoomRoom(db, connection, google, eventId) {
  if (connection?.provider !== 'zoom' || connection.status !== 'connected' || !connection.meetingUrl) return 0;
  const room = {
    zoomMeetingId: connection.externalAccountId || null,
    zoomJoinUrl: connection.meetingUrl,
    zoomStartUrl: connection.zoomStartUrl || null,
    meetUrl: null,
  };
  const open = await openBookingsQuery(db, connection.userId).get();
  let updated = 0;
  for (const { ref } of open.docs) {
    const change = await db.runTransaction(async (tx) => {
      const booking = (await tx.get(ref)).data();
      const isOpen = booking?.status === 'confirmed' || booking?.status === 'pending';
      if (!isOpen || new Date(booking.endAt) <= new Date()
        || Object.keys(room).every((key) => (booking[key] ?? null) === room[key])) return null;
      tx.update(ref, { ...room, updatedAt: FieldValue.serverTimestamp() });
      return { booking: { ...booking, ...room, id: ref.id }, newLink: booking.zoomJoinUrl !== room.zoomJoinUrl };
    });
    if (!change) continue;
    updated += 1;
    // Trocar só a senha ou o ID não muda o link do aluno.
    if (!change.newLink) continue;
    try {
      await syncBooking(db, change.booking, 'room', google, `room-${eventId}`);
    } catch (error) {
      console.error('Zoom room sync failed', ref.id, error.message);
      await ref.update({ calendarSyncStatus: 'failed', emailStatus: 'failed' });
    }
  }
  return updated;
}
