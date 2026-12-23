import { createHash } from 'node:crypto';

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.send',
];
const CALENDAR = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
export const BOOKING_PROPERTY = 'easyEnglishBookingId';

export class GoogleError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function call(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
  const text = await response.text();
  let body = {};
  try { body = text ? JSON.parse(text) : {}; } catch { /* resposta sem JSON */ }
  if (!response.ok) {
    const message = body.error_description || body.error?.message || body.error || `HTTP ${response.status}`;
    throw new GoogleError(body.error === 'invalid_grant' ? 'invalid_grant' : response.status, String(message));
  }
  return body;
}

const tokenRequest = (params) => call('https://oauth2.googleapis.com/token', {
  method: 'POST', body: new URLSearchParams(params),
});

export const exchangeCode = (code, clientId, clientSecret) => tokenRequest({
  code, client_id: clientId, client_secret: clientSecret,
  redirect_uri: 'postmessage', grant_type: 'authorization_code',
});

export const refreshAccessToken = async (refreshToken, clientId, clientSecret) => (await tokenRequest({
  refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token',
})).access_token;

export const revoke = (token) => call('https://oauth2.googleapis.com/revoke', {
  method: 'POST', body: new URLSearchParams({ token }),
});

const authorized = (token, options = {}) => ({
  ...options, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
});

export async function listEvents(token, timeMin, timeMax) {
  const events = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({
      timeMin, timeMax, singleEvents: 'true', orderBy: 'startTime', maxResults: '2500', ...(pageToken && { pageToken }),
    });
    const page = await call(`${CALENDAR}?${params}`, authorized(token));
    events.push(...(page.items || []));
    pageToken = page.nextPageToken || '';
  } while (pageToken);
  return events.filter((event) => event.status !== 'cancelled').map(toAgendaEvent);
}

// Eventos de dia inteiro vêm só com a data; o app opera no horário de Brasília (UTC-3, sem horário de verão).
const instant = (value) => new Date(value.dateTime || `${value.date}T00:00:00-03:00`).toISOString();

export function toAgendaEvent(event) {
  const declined = event.attendees?.some((a) => a.self && a.responseStatus === 'declined');
  return {
    id: event.id,
    title: event.summary || '(Sem título)',
    startAt: instant(event.start),
    endAt: instant(event.end),
    allDay: Boolean(event.start.date),
    busy: event.transparency !== 'transparent' && !declined,
    bookingId: event.extendedProperties?.private?.[BOOKING_PROPERTY] || null,
  };
}

// IDs do Google Agenda aceitam apenas [a-v0-9]; derivar do bookingId evita eventos duplicados.
export const eventIdFor = (bookingId) => `ee${createHash('sha256').update(bookingId).digest('hex').slice(0, 40)}`;

export async function saveEvent(token, booking, teacher, student) {
  const event = {
    summary: `Aula de inglês - ${student.name || 'Aluno'}`,
    description: [
      `Professor: ${teacher.name || ''}`, `Aluno: ${student.name || ''}`,
      booking.notes || '', booking.zoomJoinUrl ? `Sala Zoom: ${booking.zoomJoinUrl}` : '',
    ].filter(Boolean).join('\n'),
    start: { dateTime: booking.startAt, timeZone: booking.timezone },
    end: { dateTime: booking.endAt, timeZone: booking.timezone },
    extendedProperties: { private: { [BOOKING_PROPERTY]: booking.id } },
    ...(student.email && { attendees: [{ email: student.email }] }),
    ...(booking.zoomJoinUrl && { location: booking.zoomJoinUrl }),
  };
  // Com Zoom, conferenceData nulo tira do evento o Meet criado antes de a sala ser cadastrada.
  const changes = booking.zoomJoinUrl ? { ...event, conferenceData: null } : event;
  const patch = (id) => call(`${CALENDAR}/${encodeURIComponent(id)}?conferenceDataVersion=1&sendUpdates=none`,
    authorized(token, { method: 'PATCH', body: JSON.stringify(changes) }));
  if (booking.googleCalendarEventId) return patch(booking.googleCalendarEventId);

  const id = eventIdFor(booking.id);
  const conferenceData = booking.zoomJoinUrl ? undefined : {
    createRequest: { requestId: id, conferenceSolutionKey: { type: 'hangoutsMeet' } },
  };
  try {
    return await call(`${CALENDAR}?conferenceDataVersion=1&sendUpdates=none`,
      authorized(token, { method: 'POST', body: JSON.stringify({ ...event, id, conferenceData }) }));
  } catch (error) {
    if (error.status === 409) return patch(id);
    throw error;
  }
}

export async function deleteEvent(token, booking) {
  const id = booking.googleCalendarEventId || eventIdFor(booking.id);
  try {
    await call(`${CALENDAR}/${encodeURIComponent(id)}?sendUpdates=none`, authorized(token, { method: 'DELETE' }));
  } catch (error) {
    if (error.status !== 404 && error.status !== 410) throw error;
  }
}

const header = (value) => `=?UTF-8?B?${Buffer.from(value).toString('base64')}?=`;

export function buildMime({ to, subject, text }) {
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(to || '')) throw new Error('Destinatário de e-mail inválido.');
  return [
    `To: ${to}`,
    `Subject: ${header(subject.replace(/[\r\n]+/g, ' '))}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(text).toString('base64').replace(/.{76}/g, '$&\r\n'),
  ].join('\r\n');
}

export const sendEmail = (token, message) => call(
  'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
  authorized(token, { method: 'POST', body: JSON.stringify({ raw: Buffer.from(buildMime(message)).toString('base64url') }) }),
);
