import React, { useEffect, useState } from 'react';
import { Calendar, Link, Video } from 'lucide-react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { useAuth } from '../auth/AuthContext';
import {
  connectGoogle, disconnectGoogle, errorText, loadGoogleIdentity, syncPendingLessons,
} from '../../services/schedulingService';
import { Card } from '../../shared/design-system/Card';
import { Button } from '../../shared/design-system/Button';
import { Badge } from '../../shared/design-system/Badge';
import { Modal } from '../../shared/design-system/Modal';
import { Input } from '../../shared/design-system/Input';
import { useToast } from '../../shared/design-system/Toast';
import { TeacherProfileCard } from './TeacherProfileCard';

export const TeacherIntegrationsView: React.FC = () => {
  const { currentUser } = useAuth();
  const teacherId = currentUser?.uid || '';
  const [zoomConnected, setZoomConnected] = useState(false);
  const [zoomMeetingId, setZoomMeetingId] = useState('');
  const [zoomMeetingUrl, setZoomMeetingUrl] = useState('');
  const [zoomPasscode, setZoomPasscode] = useState('');
  const [calendarConnected, setCalendarConnected] = useState(false);
  const [calendarEmail, setCalendarEmail] = useState('');
  const [lastCalendarSync, setLastCalendarSync] = useState('');
  const [isZoomModalOpen, setIsZoomModalOpen] = useState(false);
  const [isSavingZoom, setIsSavingZoom] = useState(false);
  const [isSyncingCalendar, setIsSyncingCalendar] = useState(false);
  const { success, error } = useToast();

  useEffect(() => {
    let active = true;
    async function loadIntegrationConfig() {
      if (!teacherId) return;
      try {
        const [zoomSnapshot, calendarSnapshot] = await Promise.all([
          getDoc(doc(db, 'integrationConnections', `${teacherId}-zoom`)),
          getDoc(doc(db, 'integrationConnections', `${teacherId}-calendar`)),
        ]);
        if (!active) return;
        if (zoomSnapshot.exists()) {
          const zoomData = zoomSnapshot.data();
          setZoomConnected(zoomData.status === 'connected' && Boolean(zoomData.meetingUrl));
          setZoomMeetingId(String(zoomData.externalAccountId || ''));
          setZoomMeetingUrl(String(zoomData.meetingUrl || ''));
          setZoomPasscode(String(zoomData.passcode || ''));
        }
        if (calendarSnapshot.exists()) {
          const calendarData = calendarSnapshot.data();
          setCalendarConnected(calendarData.status === 'connected' && Boolean(calendarData.scopes?.includes('https://www.googleapis.com/auth/gmail.send')));
          setCalendarEmail(String(calendarData.externalAccountId || ''));
          setLastCalendarSync(String(calendarData.lastSyncAt || ''));
        }
      } catch (loadError) {
        console.error('Failed to load integration settings:', loadError);
        error('Não foi possível carregar as configurações de integração', String(loadError));
      }
    }

    void loadIntegrationConfig();
    loadGoogleIdentity().catch((scriptError) => console.warn(scriptError));
    return () => { active = false; };
  }, [teacherId, error]);

  const runGoogleAction = async (action: () => Promise<void>, failure: string) => {
    try {
      setIsSyncingCalendar(true);
      await action();
    } catch (actionError) {
      console.error(failure, actionError);
      error(failure, errorText(actionError));
    } finally {
      setIsSyncingCalendar(false);
    }
  };

  const syncPending = async () => {
    const { synced, failed } = await syncPendingLessons({});
    setLastCalendarSync(new Date().toISOString());
    if (failed) error(`${failed} aula(s) não puderam ser sincronizadas`, 'Tente novamente em alguns minutos.');
    else success('Google Agenda em dia', synced ? `${synced} aula(s) sincronizada(s).` : 'Nenhuma aula pendente.');
  };

  const handleConnect = () => runGoogleAction(async () => {
    const { email } = await connectGoogle();
    setCalendarConnected(true);
    setCalendarEmail(email);
    await syncPending();
  }, 'Não foi possível conectar a conta Google');

  const handleSync = () => runGoogleAction(syncPending, 'Não foi possível sincronizar o Google Agenda');

  const handleDisconnect = () => runGoogleAction(async () => {
    await disconnectGoogle({});
    setCalendarConnected(false);
    setCalendarEmail('');
    success('Conta Google desconectada', 'Novas aulas não irão para a agenda nem gerarão e-mails.');
  }, 'Não foi possível desconectar a conta Google');

  const handleSaveZoomSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!teacherId) {
      error('Não foi possível identificar a conta docente.');
      return;
    }
    try {
      setIsSavingZoom(true);
      const normalizedMeetingId = zoomMeetingId.trim();
      const normalizedMeetingUrl = zoomMeetingUrl.trim();
      const normalizedPasscode = zoomPasscode.trim();
      const startUrl = normalizedMeetingId
        ? `zoommtg://zoom.us/start?confno=${encodeURIComponent(normalizedMeetingId.replace(/\s/g, ''))}${normalizedPasscode ? `&pwd=${encodeURIComponent(normalizedPasscode)}` : ''}`
        : '';
      await setDoc(doc(db, 'integrationConnections', `${teacherId}-zoom`), {
        userId: teacherId,
        provider: 'zoom',
        status: normalizedMeetingUrl ? 'connected' : 'disconnected',
        scopes: [],
        externalAccountId: normalizedMeetingId,
        meetingUrl: normalizedMeetingUrl,
        passcode: normalizedPasscode,
        zoomStartUrl: startUrl,
        updatedAt: serverTimestamp(),
      }, { merge: true });
      setZoomConnected(Boolean(normalizedMeetingUrl));
      setIsZoomModalOpen(false);
      success('Sala Zoom salva', 'O link vale para as novas aulas e, em instantes, substitui o das aulas futuras já marcadas. Os alunos dessas aulas são avisados por e-mail.');
    } catch (saveError) {
      console.error('Failed to save Zoom room:', saveError);
      error('Não foi possível salvar a sala Zoom', String(saveError));
    } finally {
      setIsSavingZoom(false);
    }
  };

  return (
    <div className="space-y-6 text-left">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Configurações</h1>
        <p className="mt-1 text-xs text-slate-500">
          Edite sua apresentação e conecte sua conta Google para sincronizar a agenda e enviar e-mails. A sala Zoom é opcional.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="flex flex-col justify-between">
          <div>
            <div className="mb-4 flex items-start justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="rounded-xl border border-blue-200 bg-blue-50 p-2 text-blue-600">
                  <Video className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Sala Zoom</h2>
                  <p className="text-[11px] text-slate-500">Abertura pelo aplicativo ou navegador</p>
                </div>
              </div>
              <Badge variant={zoomConnected ? 'emerald' : 'slate'} dot>
                {zoomConnected ? 'Sala configurada' : 'Não configurada'}
              </Badge>
            </div>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">ID da reunião</dt>
                <dd className="font-mono font-semibold text-slate-900">{zoomMeetingId || 'Não informado'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-500">Link web</dt>
                <dd className="max-w-[65%] truncate font-medium text-slate-800">{zoomMeetingUrl || 'Não informado'}</dd>
              </div>
            </dl>
            <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
              Com a sala configurada, as aulas usam o link do Zoom no lugar do Google Meet, inclusive as futuras já marcadas. A plataforma não cria reuniões Zoom automaticamente; o botão de aula tentará abrir o aplicativo e oferece o link web como alternativa.
            </p>
          </div>
          <Button className="mt-4 w-full" variant="outline" onClick={() => setIsZoomModalOpen(true)}
            leftIcon={<Video className="h-3.5 w-3.5" />}>
            Configurar sala Zoom
          </Button>
        </Card>

        <Card className="flex flex-col justify-between">
          <div>
            <div className="mb-4 flex items-start justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="rounded-xl border border-blue-200 bg-blue-50 p-2 text-blue-600">
                  <Calendar className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Google Agenda, Gmail e Meet</h2>
                  <p className="text-[11px] text-slate-500">Sincronização automática a cada reserva</p>
                </div>
              </div>
              <Badge variant={calendarConnected ? 'emerald' : 'slate'} dot>
                {calendarConnected ? 'Conectada' : 'Não conectada'}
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
              Cada aula reservada, remarcada ou cancelada atualiza sua agenda. Os avisos por e-mail sobre aulas, conteúdos e vínculos saem pela sua conta. A conta do administrador principal também envia os avisos dos professores que não conectaram o Google. Seus compromissos do Google escondem os horários que coincidem com eles. Sem Zoom, a aula recebe um link do Google Meet.
            </p>
          </div>
          <div className="mt-4 flex gap-2">
            <Button className="flex-1" onClick={calendarConnected ? handleSync : handleConnect}
              isLoading={isSyncingCalendar} leftIcon={<Link className="h-3.5 w-3.5" />}>
              {calendarConnected ? 'Sincronizar pendentes' : 'Conectar conta Google'}
            </Button>
            {calendarConnected && (
              <Button variant="outline" onClick={handleDisconnect} disabled={isSyncingCalendar}>Desconectar</Button>
            )}
          </div>
        </Card>
      </div>

      {teacherId && <TeacherProfileCard teacherId={teacherId} />}

      <Modal isOpen={isZoomModalOpen} onClose={() => setIsZoomModalOpen(false)}
        title="Configurar sala Zoom" description="Informe o link da sua sala pessoal ou de uma reunião recorrente.">
        <form onSubmit={handleSaveZoomSettings} className="space-y-4">
          <Input label="Link de entrada (https://zoom.us/j/...)" type="url" value={zoomMeetingUrl}
            onChange={(event) => setZoomMeetingUrl(event.target.value)} required />
          <Input label="ID da reunião (para abrir o aplicativo)" value={zoomMeetingId}
            onChange={(event) => setZoomMeetingId(event.target.value)} />
          <Input label="Senha da sala (opcional)" type="password" value={zoomPasscode}
            onChange={(event) => setZoomPasscode(event.target.value)} />
          <p className="text-[11px] text-slate-500">
            O navegador pode pedir confirmação para abrir o Zoom. Se o aplicativo não estiver instalado, use o link web da reserva.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setIsZoomModalOpen(false)}>Cancelar</Button>
            <Button type="submit" isLoading={isSavingZoom}>Salvar sala</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
