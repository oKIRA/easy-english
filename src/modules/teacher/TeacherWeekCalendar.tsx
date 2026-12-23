import React from 'react';
import { ChevronLeft, ChevronRight, Lock, Unlock } from 'lucide-react';
import { AvailabilitySlot, Booking } from '../../shared/types';
import { Button } from '../../shared/design-system/Button';
import { useToast } from '../../shared/design-system/Toast';
import { errorText } from '../../services/schedulingService';
import { startOfWeek, TeacherAgenda } from './useTeacherAgenda';

const FIRST_HOUR = 7;
const LAST_HOUR = 22;
const HOUR_HEIGHT = 64;
const hours = Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, index) => index + FIRST_HOUR);

/** Já aconteceu: foi marcada como realizada ou o horário terminou. */
export const isLessonDone = (booking: Booking) => booking.status === 'completed'
  || (booking.status === 'confirmed' && new Date(booking.endAt).getTime() <= Date.now());

export const bookingColor = (booking: Booking) => {
  if (booking.status === 'cancelled' || booking.status === 'failed') return 'border-slate-400 bg-slate-50 text-slate-600';
  if (isLessonDone(booking)) return 'border-red-500 bg-red-50 text-red-950';
  return 'border-orange-500 bg-orange-50 text-orange-950';
};

export const bookingStatusLabel = (booking: Booking) => {
  if (booking.status === 'cancelled') return 'Cancelada';
  if (isLessonDone(booking)) return 'Já feita';
  if (booking.rescheduledAt) return 'Remarcada';
  return booking.status === 'pending' ? 'Pendente' : 'Agendada';
};

const time = (value: Date) => value.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Posição do item dentro da coluna do dia, ou null se ele não aparece nela. */
function placeInDay(item: { startAt: string; endAt: string }, day: Date) {
  const opens = new Date(day).setHours(FIRST_HOUR, 0, 0, 0);
  const closes = new Date(day).setHours(LAST_HOUR, 0, 0, 0);
  const start = Math.max(new Date(item.startAt).getTime(), opens);
  const end = Math.min(new Date(item.endAt).getTime(), closes);
  if (start >= end) return null;
  return {
    top: `${((start - opens) / 3600000) * HOUR_HEIGHT}px`,
    height: `${Math.max(22, ((end - start) / 3600000) * HOUR_HEIGHT)}px`,
  };
}

interface TeacherWeekCalendarProps {
  agenda: TeacherAgenda;
  onConnectGoogle?: () => void;
  renderBookingActions?: (booking: Booking) => React.ReactNode;
}

export const TeacherWeekCalendar: React.FC<TeacherWeekCalendarProps> = ({
  agenda, onConnectGoogle, renderBookingActions,
}) => {
  const { success, error } = useToast();
  const weekStart = startOfWeek(agenda.weekOffset);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(weekStart);
    date.setDate(weekStart.getDate() + index);
    return date;
  });
  // Aula cancelada não ocupa espaço na grade: o mesmo horário pode ter sido reservado de novo.
  const lessons = agenda.bookings.filter((booking) => booking.status !== 'cancelled' && booking.status !== 'failed');
  const openSlots = agenda.slots.filter((slot) => slot.status !== 'booked');

  const handleToggle = async (slot: AvailabilitySlot) => {
    try {
      await agenda.toggleSlot(slot);
      success(slot.status === 'blocked' ? 'Horário liberado para os alunos' : 'Horário bloqueado');
    } catch (toggleError) {
      error('Não foi possível alterar o horário', errorText(toggleError));
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Minha agenda da semana</h2>
          <p className="mt-1 text-[11px] text-slate-500">
            Aulas, horários disponíveis e compromissos do Google. Clique em um horário para bloquear ou liberar.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" aria-label="Semana anterior"
            onClick={() => agenda.setWeekOffset((offset) => offset - 1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="outline" onClick={() => agenda.setWeekOffset(0)}>Hoje</Button>
          <Button size="sm" variant="outline" aria-label="Próxima semana"
            onClick={() => agenda.setWeekOffset((offset) => offset + 1)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <span className="hidden text-[11px] font-medium text-slate-500 sm:inline">
            {days[0].toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} –{' '}
            {days[6].toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })}
          </span>
        </div>
      </div>

      {agenda.googleConnected === false && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <span>Conecte sua conta Google para sincronizar a agenda e enviar os avisos por e-mail.</span>
          {onConnectGoogle && <Button size="sm" variant="outline" onClick={onConnectGoogle}>Conectar Google</Button>}
        </div>
      )}
      {agenda.googleError && (
        <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
          Não foi possível ler o Google Agenda: {agenda.googleError}
        </p>
      )}
      {agenda.loadError && (
        <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
          Não foi possível carregar a agenda: {agenda.loadError}
        </p>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-2 text-[10px] font-medium text-slate-600">
        {[['bg-green-500', 'Disponível'], ['bg-orange-500', 'Aula a fazer'], ['bg-red-500', 'Aula já feita'],
          ['bg-slate-400', 'Bloqueado'], ['bg-purple-400', 'Google Agenda'],
        ].map(([color, label]) => (
          <span key={label} className="flex items-center gap-1.5"><i className={`h-2.5 w-2.5 rounded-sm ${color}`} /> {label}</span>
        ))}
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[1080px]">
          <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-slate-200">
            <div />
            {days.map((day) => {
              const nextDay = new Date(day);
              nextDay.setDate(day.getDate() + 1);
              return (
                <div key={day.getTime()} className="min-w-0 border-l border-slate-100 px-2 py-2 text-center">
                  <span className="block text-[10px] font-semibold uppercase text-slate-500">
                    {day.toLocaleDateString('pt-BR', { weekday: 'short' })}
                  </span>
                  <span className={`mt-1 inline-flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                    day.toDateString() === new Date().toDateString() ? 'bg-blue-600 text-white' : 'text-slate-800'
                  }`}>{day.getDate()}</span>
                  {agenda.googleEvents
                    .filter((event) => event.allDay && new Date(event.startAt) < nextDay && new Date(event.endAt) > day)
                    .map((event) => (
                      <span key={event.id} title={event.title}
                        className="mt-1 block truncate rounded bg-purple-100 px-1 text-[10px] text-purple-900">{event.title}</span>
                    ))}
                </div>
              );
            })}
          </div>
          <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))]">
            <div>
              {hours.map((hour) => (
                <div key={hour} className="h-16 border-b border-slate-100 pr-2 pt-1 text-right text-[10px] text-slate-400">
                  {String(hour).padStart(2, '0')}:00
                </div>
              ))}
            </div>
            {days.map((day) => (
              <div key={day.getTime()} className="relative border-l border-slate-100">
                {hours.map((hour) => <div key={hour} className="h-16 border-b border-slate-100" />)}
                {agenda.googleEvents.filter((event) => !event.allDay).map((event) => {
                  const style = placeInDay(event, day);
                  return style && (
                    <div key={event.id} style={style} title={event.title}
                      className="absolute left-0 right-0 overflow-hidden border-l-4 border-purple-400 bg-purple-50 px-1.5 py-0.5 text-[10px] text-purple-950">
                      <p className="truncate">{event.title}</p>
                    </div>
                  );
                })}
                {openSlots.map((slot) => {
                  const style = placeInDay(slot, day);
                  const blocked = slot.status === 'blocked';
                  const past = new Date(slot.startAt).getTime() <= Date.now();
                  const Icon = blocked ? Lock : Unlock;
                  return style && (
                    <button key={slot.id} type="button" style={style} disabled={past}
                      onClick={() => void handleToggle(slot)}
                      title={past ? 'Horário já passou' : blocked ? 'Liberar horário' : 'Bloquear horário'}
                      className={`absolute left-3 right-1 z-[5] flex items-start gap-1 overflow-hidden rounded-md border border-dashed px-1.5 py-1 text-left text-[10px] disabled:opacity-40 ${
                        blocked ? 'border-slate-400 bg-slate-200 text-slate-700' : 'border-green-600 bg-green-50 text-green-900 hover:bg-green-100'
                      }`}>
                      <Icon className="h-3 w-3 shrink-0" />
                      <span className="truncate">{time(new Date(slot.startAt))} {blocked ? 'Bloqueado' : 'Disponível'}</span>
                    </button>
                  );
                })}
                {lessons.map((booking) => {
                  const style = placeInDay(booking, day);
                  return style && (
                    <article key={booking.id} style={style}
                      className={`absolute left-1 right-1 z-10 overflow-hidden rounded-md border-l-4 p-1 text-[10px] shadow-sm ${bookingColor(booking)}`}>
                      <p className={`truncate font-bold ${renderBookingActions ? 'pr-4' : ''}`}>{agenda.studentNames[booking.studentId] || 'Aluno'}</p>
                      <p className="truncate">{time(new Date(booking.startAt))} · {bookingStatusLabel(booking)}</p>
                      {renderBookingActions?.(booking)}
                    </article>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      {agenda.loading && <p className="text-center text-xs text-slate-400">Carregando agenda...</p>}
    </section>
  );
};
