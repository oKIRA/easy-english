import { getFunctions, httpsCallable } from 'firebase/functions';
import { activeFirebaseConfig, app } from '../infrastructure/firebase/firebase';
import { AssessmentResult, AvailabilitySlot } from '../shared/types';

export interface GoogleAgendaEvent {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  busy: boolean;
}

export type OpenSlot = Pick<AvailabilitySlot, 'id' | 'teacherId' | 'startAt' | 'endAt' | 'timezone' | 'status'>;

const functions = getFunctions(app, 'us-west1');

export function callable<Input, Output>(name: string) {
  const invoke = httpsCallable<Input, Output>(functions, name);
  return async (input: Input): Promise<Output> => (await invoke(input)).data;
}

export const getOpenSlots = callable<Record<string, never>, {
  teacherId: string; teacherName: string; slots: OpenSlot[];
}>('getOpenSlots');
export const bookSlot = callable<{ slotId: string; notes: string }, { id: string }>('bookSlot');
export const cancelBooking = callable<{ bookingId: string }, { status: string }>('cancelBooking');
export const rescheduleBooking = callable<{ bookingId: string; startAt: string }, {
  startAt: string; endAt: string;
}>('rescheduleBooking');
/** Desfaz uma aula marcada como feita por engano. */
export const reopenBooking = callable<{ bookingId: string }, { status: string }>('reopenBooking');
export const getGoogleAgenda = callable<{ timeMin: string; timeMax: string }, {
  connected: boolean; events: GoogleAgendaEvent[];
}>('getGoogleAgenda');
export const syncPendingLessons = callable<Record<string, never>, {
  synced: number; failed: number;
}>('syncPendingLessons');
export const submitQuiz = callable<{
  assessmentId: string; answers: Record<string, string>;
}, AssessmentResult>('submitQuiz');
export const disconnectGoogle = callable<Record<string, never>, Record<string, never>>('disconnectGoogle');
const sendGoogleCode = callable<{ code: string }, { email: string }>('connectGoogle');

export const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const GOOGLE_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.send',
].join(' ');

interface CodeClientConfig {
  client_id: string;
  scope: string;
  ux_mode: 'popup';
  callback: (response: { code?: string; error?: string }) => void;
  error_callback: (error: { type: string }) => void;
}

declare global {
  interface Window {
    google?: { accounts: { oauth2: { initCodeClient: (config: CodeClientConfig) => { requestCode: () => void } } } };
  }
}

let googleScript: Promise<void> | null = null;

/** Carregue antes do clique: abrir o pop-up depois de um download pode fazer o navegador bloqueá-lo. */
export function loadGoogleIdentity(): Promise<void> {
  googleScript ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      googleScript = null;
      reject(new Error('Não foi possível carregar o login do Google. Verifique a conexão.'));
    };
    document.head.appendChild(script);
  });
  return googleScript;
}

/** O professor autoriza uma vez; o servidor guarda a autorização e passa a criar eventos e enviar e-mails. */
export async function connectGoogle(): Promise<{ email: string }> {
  await loadGoogleIdentity();
  const code = await new Promise<string>((resolve, reject) => {
    window.google!.accounts.oauth2.initCodeClient({
      client_id: activeFirebaseConfig.oAuthClientId,
      scope: GOOGLE_SCOPES,
      ux_mode: 'popup',
      callback: (response) => (response.code
        ? resolve(response.code)
        : reject(new Error('A autorização do Google não foi concedida.'))),
      error_callback: (error) => reject(new Error(error.type === 'popup_failed_to_open'
        ? 'O navegador bloqueou a janela do Google. Permita pop-ups para este site.'
        : 'A janela do Google foi fechada antes de concluir a autorização.')),
    }).requestCode();
  });
  return sendGoogleCode({ code });
}
