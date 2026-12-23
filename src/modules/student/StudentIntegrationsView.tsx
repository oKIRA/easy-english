import React, { useEffect, useState } from 'react';
import { Calendar, Clock, Link } from 'lucide-react';
import {
  GoogleAuthProvider,
  linkWithPopup,
  reauthenticateWithPopup,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../../infrastructure/firebase/firebase';
import { useAuth } from '../auth/AuthContext';
import { Booking } from '../../shared/types';
import { Card, CardHeader } from '../../shared/design-system/Card';
import { Button } from '../../shared/design-system/Button';
import { Badge } from '../../shared/design-system/Badge';
import { useToast } from '../../shared/design-system/Toast';

const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';

export const StudentIntegrationsView: React.FC = () => {
  const { currentUser } = useAuth();
  const studentId = currentUser?.uid || '';
  const [calendarConnected, setCalendarConnected] = useState(false);
  const [calendarEmail, setCalendarEmail] = useState('');
  const [lastCalendarSync, setLastCalendarSync] = useState('');
  const [selectedTimezone, setSelectedTimezone] = useState(currentUser?.timezone || '');
  const [isSyncingCalendar, setIsSyncingCalendar] = useState(false);
  const { success, error } = useToast();

  useEffect(() => {
    let active = true;

    async function loadIntegrationConfig() {
      if (!studentId) return;
      try {
        const snapshot = await getDoc(doc(db, 'integrationConnections', `${studentId}-calendar`));
        if (!active) return;
        const isGoogleLinked = auth.currentUser?.providerData.some(
          (provider) => provider.providerId === 'google.com'
        ) || false;
        if (snapshot.exists()) {
          const data = snapshot.data();
          setCalendarConnected(data.status === 'connected' && isGoogleLinked);
          setCalendarEmail(isGoogleLinked ? String(data.externalAccountId || '') : '');
          setLastCalendarSync(String(data.lastSyncAt || ''));
        }
      } catch (loadError) {
        console.error('Failed to load student calendar settings:', loadError);
        error('Não foi possível carregar as configurações da agenda', String(loadError));
      }
    }

    setSelectedTimezone(currentUser?.timezone || '');
    void loadIntegrationConfig();
    return () => { active = false; };
  }, [currentUser?.timezone, error, studentId]);

  const authorizeGoogleCalendar = async (): Promise<string> => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser || firebaseUser.uid !== studentId) {
      throw new Error('Sessão autenticada não encontrada. Entre novamente e tente sincronizar.');
    }

    const provider = new GoogleAuthProvider();
    provider.addScope(GOOGLE_CALENDAR_SCOPE);
    provider.setCustomParameters({ prompt: 'consent' });
    const isGoogleLinked = firebaseUser.providerData.some(
      (item) => item.providerId === 'google.com'
    );
    const result = isGoogleLinked
      ? await reauthenticateWithPopup(firebaseUser, provider)
      : await linkWithPopup(firebaseUser, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('O Google não retornou autorização para acessar a agenda.');
    }

    await setDoc(doc(db, 'integrationConnections', `${studentId}-calendar`), {
      userId: studentId,
      provider: 'google_calendar',
      status: 'connected',
      scopes: [GOOGLE_CALENDAR_SCOPE],
      externalAccountId: result.user.email || '',
      connectedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    }, { merge: true });

    setCalendarConnected(true);
    setCalendarEmail(result.user.email || '');
    return credential.accessToken;
  };

  const handleSyncCalendar = async () => {
    if (!studentId) {
      error('Não foi possível identificar a conta de aluno.');
      return;
    }

    try {
      setIsSyncingCalendar(true);
      const accessToken = await authorizeGoogleCalendar();
      const bookingSnapshot = await getDocs(query(
        collection(db, 'bookings'),
        where('studentId', '==', studentId)
      ));
      const bookings = bookingSnapshot.docs.map(
        (item) => ({ id: item.id, ...item.data() } as Booking)
      );
      const teacherIds = [...new Set(bookings.map((booking) => booking.teacherId))];
      const teacherSnapshots = await Promise.all(
        teacherIds.map((teacherId) => getDoc(doc(db, 'users', teacherId)))
      );
      const teacherNames = new Map(
        teacherSnapshots.map((teacher) => [teacher.id, String(teacher.data()?.name || 'Professor')])
      );
      let synced = 0;
      let failed = 0;
      let firstFailure = '';

      for (const booking of bookings) {
        if (booking.status === 'cancelled' && !booking.studentGoogleCalendarEventId) continue;
        if (booking.status === 'failed') continue;
        // O professor já convidou esta mesma conta Google: criar outro evento duplicaria a aula.
        if (booking.calendarSyncStatus === 'synced' && !booking.studentGoogleCalendarEventId
          && auth.currentUser?.providerData.some((item) =>
            item.providerId === 'google.com' && item.email?.toLowerCase() === currentUser?.email.toLowerCase())) continue;

        try {
          const event = {
            summary: `Aula de inglês - ${teacherNames.get(booking.teacherId) || 'Professor'}${
              booking.status === 'completed' ? ' (Realizada)' : booking.rescheduledAt ? ' (Remarcada)' : ''
            }`,
            description: [
              `Professor: ${teacherNames.get(booking.teacherId) || 'Professor'}`,
              booking.notes || '',
              booking.zoomJoinUrl ? `Sala Zoom: ${booking.zoomJoinUrl}` : '',
            ].filter(Boolean).join('\n'),
            location: booking.zoomJoinUrl || booking.meetUrl || undefined,
            start: {
              dateTime: new Date(booking.startAt).toISOString(),
              timeZone: booking.timezone || currentUser?.timezone || 'UTC',
            },
            end: {
              dateTime: new Date(booking.endAt).toISOString(),
              timeZone: booking.timezone || currentUser?.timezone || 'UTC',
            },
            status: booking.status === 'cancelled' ? 'cancelled' : 'confirmed',
          };
          const eventPath = `https://www.googleapis.com/calendar/v3/calendars/primary/events${booking.studentGoogleCalendarEventId
            ? `/${encodeURIComponent(booking.studentGoogleCalendarEventId)}`
            : ''}`;
          const response = await fetch(eventPath, {
            method: booking.studentGoogleCalendarEventId ? 'PATCH' : 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(event),
          });
          const result = await response.json() as { id?: string; error?: { message?: string } };
          if (!response.ok) {
            throw new Error(result.error?.message || `Google Calendar retornou HTTP ${response.status}.`);
          }
          await updateDoc(doc(db, 'bookings', booking.id), {
            studentGoogleCalendarEventId: result.id || booking.studentGoogleCalendarEventId || null,
            studentCalendarSyncStatus: 'synced',
            updatedAt: serverTimestamp(),
          });
          synced += 1;
        } catch (syncError) {
          failed += 1;
          if (!firstFailure) {
            firstFailure = syncError instanceof Error ? syncError.message : String(syncError);
          }
          await updateDoc(doc(db, 'bookings', booking.id), {
            studentCalendarSyncStatus: 'failed',
            updatedAt: serverTimestamp(),
          });
        }
      }

      const syncAt = new Date().toISOString();
      await setDoc(doc(db, 'integrationConnections', `${studentId}-calendar`), {
        lastSyncAt: syncAt,
        updatedAt: serverTimestamp(),
      }, { merge: true });
      setLastCalendarSync(syncAt);
      if (failed) {
        error(`${synced} evento(s) sincronizado(s); ${failed} falharam.`, firstFailure);
      } else {
        success('Agenda Google sincronizada', `${synced} evento(s) atualizado(s) na sua agenda.`);
      }
    } catch (syncError) {
      console.error('Google Calendar synchronization failed:', syncError);
      error('Não foi possível sincronizar o Google Calendar', String(syncError));
    } finally {
      setIsSyncingCalendar(false);
    }
  };

  const handleTimezoneChange = async (timezone: string) => {
    if (!currentUser) return;
    const previousTimezone = selectedTimezone;
    setSelectedTimezone(timezone);
    try {
      await updateDoc(doc(db, 'users', currentUser.uid), {
        timezone,
        updatedAt: new Date().toISOString(),
      });
      success('Fuso horário atualizado');
    } catch (saveError) {
      setSelectedTimezone(previousTimezone);
      error('Não foi possível salvar o fuso horário', String(saveError));
    }
  };

  return (
    <div className="space-y-6 text-left">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Preferências e Google Agenda</h1>
        <p className="mt-1 text-xs text-slate-500">
          Autorize o Google Calendar para adicionar ou atualizar suas aulas confirmadas. A sincronização é manual.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="flex flex-col justify-between">
          <div>
            <div className="mb-4 flex items-start justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="rounded-xl border border-blue-200 bg-blue-50 p-2 text-blue-600">
                  <Calendar className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Google Calendar</h2>
                  <p className="text-[11px] text-slate-500">Sincronização de reservas sob demanda</p>
                </div>
              </div>
              <Badge variant={calendarConnected ? 'emerald' : 'slate'} dot>
                {calendarConnected ? 'Conta autorizada' : 'Autorização necessária'}
              </Badge>
            </div>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Conta vinculada</dt>
                <dd className="truncate font-semibold text-slate-900">{calendarEmail || 'Ainda não vinculada'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Última sincronização</dt>
                <dd className="font-medium text-slate-800">
                  {lastCalendarSync ? new Date(lastCalendarSync).toLocaleString('pt-BR') : 'Ainda não sincronizada'}
                </dd>
              </div>
            </dl>
            <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
              Os eventos incluem o link da sala Zoom quando o professor configurou um. Cancelamentos e remarcações serão atualizados na próxima sincronização.
            </p>
          </div>
          <Button className="mt-4 w-full" onClick={handleSyncCalendar} isLoading={isSyncingCalendar}
            leftIcon={<Link className="h-3.5 w-3.5" />}>
            {calendarConnected ? 'Sincronizar agora' : 'Autorizar e sincronizar'}
          </Button>
        </Card>

        <Card>
          <CardHeader
            title="Fuso horário preferencial"
            subtitle="Define como os horários das aulas são apresentados"
            icon={<Clock className="h-5 w-5 text-blue-600" />}
          />
          <div className="space-y-4 text-xs">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Fuso horário atual
              </label>
              <select
                value={selectedTimezone}
                onChange={(event) => void handleTimezoneChange(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs font-mono"
              >
                <option value="">Selecione um fuso horário</option>
                <option value="America/Sao_Paulo">America/Sao_Paulo (Horário de Brasília, UTC-3)</option>
                <option value="America/Manaus">America/Manaus (UTC-4)</option>
                <option value="America/Noronha">America/Noronha (UTC-2)</option>
                <option value="Europe/London">Europe/London (GMT/BST)</option>
                <option value="America/New_York">America/New_York (EST/EDT)</option>
              </select>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 leading-relaxed text-slate-600">
              As reservas são armazenadas em UTC e exibidas no fuso horário configurado acima.
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};
