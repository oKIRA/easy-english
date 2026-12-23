import React, { useState } from 'react';
import {
  Calendar as CalendarIcon,
  Clock,
  Plus,
  Video,
  CheckCircle2,
  XCircle,
  CalendarCheck,
  Trash2,
  Lock,
  Undo2,
  Unlock,
} from 'lucide-react';
import { collection, doc, deleteDoc, updateDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { useAuth } from '../auth/AuthContext';
import { AvailabilitySlot, Booking } from '../../shared/types';
import { cancelBooking, errorText, reopenBooking, rescheduleBooking } from '../../services/schedulingService';
import { Button } from '../../shared/design-system/Button';
import { Card } from '../../shared/design-system/Card';
import { ActionMenu, MenuAction } from '../../shared/design-system/ActionMenu';
import { Badge } from '../../shared/design-system/Badge';
import { Modal } from '../../shared/design-system/Modal';
import { Input } from '../../shared/design-system/Input';
import { useToast } from '../../shared/design-system/Toast';
import { useTeacherAgenda } from './useTeacherAgenda';
import { bookingColor, bookingStatusLabel, isLessonDone, TeacherWeekCalendar } from './TeacherWeekCalendar';
import { buildSlots } from './slotPlanner';

const localDate = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export const TeacherScheduleView: React.FC = () => {
  const { currentUser } = useAuth();
  const teacherId = currentUser?.uid || '';

  const agenda = useTeacherAgenda(teacherId);
  const { bookings, studentNames } = agenda;
  const slots = agenda.slots.filter((slot) => new Date(slot.endAt).getTime() > Date.now());
  const [rescheduleTarget, setRescheduleTarget] = useState<Booking | null>(null);
  const [rescheduledStart, setRescheduledStart] = useState('');
  const [isRescheduling, setIsRescheduling] = useState(false);

  // New slot modal
  const [isSlotModalOpen, setIsSlotModalOpen] = useState(false);
  const [slotDate, setSlotDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return localDate(d);
  });
  const [slotTime, setSlotTime] = useState('14:00');
  const [slotEndTime, setSlotEndTime] = useState('18:00');
  const [slotDuration, setSlotDuration] = useState(45);
  const [slotWeeks, setSlotWeeks] = useState(1);
  const [isSavingSlots, setIsSavingSlots] = useState(false);

  const { success, error } = useToast();
  const formatLocalDateTime = (date: Date) => {
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return localDate.toISOString().slice(0, 16);
  };

  const handleCreateSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    const planned = buildSlots({
      date: slotDate, startTime: slotTime, endTime: slotEndTime, durationMinutes: slotDuration, weeks: slotWeeks,
    });
    if (!planned.length) {
      error('Nenhum horário futuro cabe neste intervalo', 'Confira a data, o início, o fim e a duração da aula.');
      return;
    }
    const occupied = [
      ...agenda.slots,
      ...bookings.filter((booking) => booking.status === 'confirmed' || booking.status === 'pending'),
    ];
    const fresh = planned.filter((slot) => !occupied.some((item) =>
      new Date(slot.startAt) < new Date(item.endAt) && new Date(item.startAt) < new Date(slot.endAt)));
    if (!fresh.length) {
      error('Todos esses horários já estão na sua agenda');
      return;
    }
    try {
      setIsSavingSlots(true);
      const batch = writeBatch(db);
      fresh.forEach((slot) => {
        const reference = doc(collection(db, 'availabilitySlots'));
        batch.set(reference, {
          id: reference.id,
          teacherId,
          ...slot,
          timezone: 'America/Sao_Paulo',
          status: 'available',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      setIsSlotModalOpen(false);
      const skipped = planned.length - fresh.length;
      success(`${fresh.length} horário(s) publicado(s)`, skipped ? `${skipped} já existia(m) e foi(ram) ignorado(s).` : undefined);
    } catch (err) {
      error('Falha ao publicar horários', errorText(err));
    } finally {
      setIsSavingSlots(false);
    }
  };

  const handleToggleSlot = async (slot: AvailabilitySlot) => {
    try {
      await agenda.toggleSlot(slot);
      success(slot.status === 'blocked' ? 'Horário liberado para os alunos' : 'Horário bloqueado');
    } catch (err) {
      error('Não foi possível alterar o horário', errorText(err));
    }
  };

  const handleDeleteSlot = async (slotId: string) => {
    try {
      await deleteDoc(doc(db, 'availabilitySlots', slotId));
      success('Horário removido com sucesso.');
    } catch {
      error('Erro ao excluir horário');
    }
  };

  const handleCompleteBooking = async (booking: Booking) => {
    try {
      await updateDoc(doc(db, 'bookings', booking.id), { status: 'completed', updatedAt: serverTimestamp() });
      success('Aula marcada como feita', new Date(booking.endAt).getTime() > Date.now()
        ? 'Foi sem querer? Desfaça nos três pontinhos da aula.' : undefined);
    } catch {
      error('Erro ao atualizar aula');
    }
  };

  const handleReopenBooking = async (bookingId: string) => {
    try {
      await reopenBooking({ bookingId });
      success('Aula de volta à agenda');
    } catch (reopenError) {
      error('Não foi possível desfazer', errorText(reopenError));
    }
  };

  const handleCancelBooking = async (booking: Booking) => {
    if (!window.confirm('Cancelar esta aula? O aluno será avisado e o horário ficará bloqueado.')) return;
    try {
      await cancelBooking({ bookingId: booking.id });
      success('Aula cancelada', 'O horário ficou bloqueado. Libere-o na agenda se quiser oferecê-lo de novo.');
    } catch (cancelError) {
      error('Não foi possível cancelar a aula', errorText(cancelError));
    }
  };

  const openReschedule = (booking: Booking) => {
    setRescheduleTarget(booking);
    setRescheduledStart(formatLocalDateTime(new Date(booking.startAt)));
  };

  const handleRescheduleBooking = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!rescheduleTarget || !rescheduledStart) return;
    try {
      setIsRescheduling(true);
      await rescheduleBooking({ bookingId: rescheduleTarget.id, startAt: new Date(rescheduledStart).toISOString() });
      setRescheduleTarget(null);
      success('Aula remarcada', 'Com a conta Google conectada, o evento é atualizado e vocês dois recebem um e-mail.');
    } catch (rescheduleError) {
      error('Não foi possível remarcar a aula', errorText(rescheduleError));
    } finally {
      setIsRescheduling(false);
    }
  };

  const openRoom = (booking: Booking) => {
    const roomUrl = booking.zoomStartUrl || booking.zoomJoinUrl || booking.meetUrl;
    if (roomUrl) window.open(roomUrl, '_blank', 'noopener,noreferrer');
    else error('Esta aula ainda não tem uma sala de vídeo.', 'Conecte sua conta Google ou configure o Zoom.');
  };

  /** Menu de três pontinhos: o que dá para fazer com a aula depende do status dela. */
  const lessonActions = (booking: Booking): MenuAction[] => {
    const cancel = { label: 'Cancelar aula', icon: XCircle, onClick: () => void handleCancelBooking(booking), danger: true };
    if (booking.status === 'completed') {
      const isOver = new Date(booking.endAt).getTime() <= Date.now();
      return isOver ? [cancel]
        : [{ label: 'Desfazer: voltar para agendada', icon: Undo2, onClick: () => void handleReopenBooking(booking.id) }, cancel];
    }
    if (booking.status !== 'confirmed' && booking.status !== 'pending') return [];
    return [
      { label: 'Iniciar aula', icon: Video, onClick: () => openRoom(booking) },
      { label: 'Marcar como feita', icon: CheckCircle2, onClick: () => void handleCompleteBooking(booking) },
      { label: 'Remarcar aula', icon: CalendarIcon, onClick: () => openReschedule(booking) },
      cancel,
    ];
  };

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Disponibilidade & Agenda de Aulas</h1>
          <p className="text-xs text-slate-500 mt-1">
            Configure horários em que você aceita reservas e gerencie as aulas confirmadas.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => setIsSlotModalOpen(true)}
          leftIcon={<Plus className="w-3.5 h-3.5" />}
        >
          Publicar Horários
        </Button>
      </div>

      <TeacherWeekCalendar agenda={agenda} renderBookingActions={(booking) => (<>
        <ActionMenu label="Opções da aula" actions={lessonActions(booking)} className="absolute right-0.5 top-0.5" />
        {/* Em aulas com menos de 1 hora os ícones não cabem; o menu tem as mesmas ações. */}
        {(booking.status === 'confirmed' || booking.status === 'pending')
          && new Date(booking.endAt).getTime() - new Date(booking.startAt).getTime() >= 3600000 && (
          <div className="mt-1 flex gap-1">
            {([
              ['Iniciar aula', Video, () => openRoom(booking)],
              ['Marcar como feita', CheckCircle2, () => void handleCompleteBooking(booking)],
              ['Remarcar aula', CalendarIcon, () => openReschedule(booking)],
              ['Cancelar aula', XCircle, () => void handleCancelBooking(booking)],
            ] as const).map(([label, Icon, onClick]) => (
              <button key={label} type="button" title={label} aria-label={label} onClick={onClick}
                className="rounded bg-white/80 p-1 hover:bg-white">
                <Icon className="h-3 w-3" />
              </button>
            ))}
          </div>
        )}
      </>)} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Confirmed Bookings */}
        <div className="space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2">
            <CalendarCheck className="w-4 h-4 text-emerald-600" /> Aulas Agendadas com Alunos ({bookings.length})
          </h2>

          <div className="space-y-3">
            {bookings.length > 0 ? (
              bookings.map((b) => (
                <Card key={b.id} className={`border-l-4 ${bookingColor(b).split(' ')[0]}`}>
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 text-xs">
                          {new Date(b.startAt).toLocaleDateString('pt-BR', {
                            weekday: 'long',
                            day: 'numeric',
                            month: 'short',
                          })}
                        </span>
                        <Badge
                          variant={b.status === 'cancelled' ? 'slate' : isLessonDone(b) ? 'rose' : 'amber'}
                          size="sm">
                          {bookingStatusLabel(b)}
                        </Badge>
                      </div>
                      <p className="text-sm font-semibold text-blue-700 mt-1">
                        {new Date(b.startAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} -{' '}
                        {new Date(b.endAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      </p>
                      <p className="text-xs text-slate-600 mt-1 font-medium">
                        Aluno: {studentNames[b.studentId] || 'Aluno'}
                      </p>
                      {b.notes && <p className="text-[11px] text-slate-400 italic mt-0.5">{b.notes}</p>}
                      {(b.emailStatus === 'failed' || b.calendarSyncStatus === 'failed') && (
                        <p className="mt-0.5 text-[11px] text-rose-600">
                          Falha ao avisar pelo Google. Use “Sincronizar pendentes” em Integrações.
                        </p>
                      )}
                    </div>

                    <div className="text-right">
                      {(b.status === 'confirmed' || b.status === 'pending') && <div className="flex flex-col gap-1">
                        <Button size="sm" variant="ghost" onClick={() => openRoom(b)} className="text-[11px]">
                          Iniciar aula
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => void handleCompleteBooking(b)} className="text-[11px]">
                          Concluída
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => openReschedule(b)} className="text-[11px]">
                          Remarcar
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => void handleCancelBooking(b)} className="text-[11px] text-rose-600">
                          Cancelar
                        </Button>
                      </div>}
                      {b.status === 'completed' && <ActionMenu label="Opções da aula" actions={lessonActions(b)} />}
                    </div>
                  </div>

                  {(b.zoomJoinUrl || b.meetUrl) && (
                    <div className="pt-3 border-t border-slate-100 mt-3 flex items-center justify-between text-xs">
                      <span className="text-[11px] font-mono text-slate-500">{b.zoomJoinUrl ? `ID: ${b.zoomMeetingId || 'Zoom'}` : 'Google Meet'}</span>
                      <a
                        href={b.zoomJoinUrl || b.meetUrl || undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold transition-colors"
                      >
                        <Video className="w-3.5 h-3.5" /> Abrir sala
                      </a>
                    </div>
                  )}
                </Card>
              ))
            ) : (
              <Card className="text-center py-12 text-slate-400 text-xs">
                Nenhuma aula agendada no momento.
              </Card>
            )}
          </div>
        </div>

        {/* Availability Slots Grid */}
        <div className="space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2">
            <Clock className="w-4 h-4 text-blue-600" /> Meus Slots de Disponibilidade ({slots.length})
          </h2>

          <div className="space-y-2">
            {slots.length > 0 ? (
              slots.map((s) => (
                <div
                  key={s.id}
                  className="p-3 rounded-xl border border-slate-200 bg-white flex items-center justify-between shadow-2xs text-xs"
                >
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-blue-50 text-blue-600">
                      <CalendarIcon className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="font-semibold text-slate-900 block">
                        {new Date(s.startAt).toLocaleDateString('pt-BR', {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'short',
                        })}
                      </span>
                      <span className="text-slate-500 font-mono text-[11px]">
                        {new Date(s.startAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} -{' '}
                        {new Date(s.endAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <Badge variant={s.status === 'booked' ? 'amber' : s.status === 'blocked' ? 'slate' : 'emerald'} size="sm">
                      {s.status === 'booked' ? 'Reservado' : s.status === 'blocked' ? 'Bloqueado' : 'Disponível'}
                    </Badge>
                    {s.status !== 'booked' && (
                      <button
                        onClick={() => void handleToggleSlot(s)}
                        className="p-1 rounded text-slate-400 hover:text-blue-600 transition-colors"
                        title={s.status === 'blocked' ? 'Liberar horário' : 'Bloquear horário'}
                      >
                        {s.status === 'blocked' ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                      </button>
                    )}
                    {s.status !== 'booked' && (
                      <button
                        onClick={() => handleDeleteSlot(s.id)}
                        className="p-1 rounded text-slate-400 hover:text-rose-600 transition-colors"
                        title="Excluir slot"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <Card className="text-center py-12 text-slate-400 text-xs">
                Nenhum slot cadastrado. Clique em "Publicar Horários" para abrir sua agenda.
              </Card>
            )}
          </div>
        </div>
      </div>

      {/* Modal: New Availability Slot */}
      <Modal
        isOpen={isSlotModalOpen}
        onClose={() => setIsSlotModalOpen(false)}
        title="Publicar horários na agenda"
        description="O intervalo será dividido em aulas que seus alunos vinculados poderão reservar."
      >
        <form onSubmit={handleCreateSlot} className="space-y-4 text-xs">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Data</label>
            <input
              type="date"
              value={slotDate}
              onChange={(e) => setSlotDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 p-2 text-xs text-slate-900 font-mono"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Input label="Fim do intervalo" type="time" value={slotEndTime}
              onChange={(e) => setSlotEndTime(e.target.value)} required />
            <Input label="Repetir por quantas semanas" type="number" min={1} max={12} value={slotWeeks}
              onChange={(e) => setSlotWeeks(Number(e.target.value))} required />
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Horário de Início</label>
              <input
                type="time"
                value={slotTime}
                onChange={(e) => setSlotTime(e.target.value)}
                className="w-full rounded-lg border border-slate-300 p-2 text-xs text-slate-900 font-mono"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Duração da Aula (min)</label>
              <select
                value={slotDuration}
                onChange={(e) => setSlotDuration(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
              >
                <option value={30}>30 minutos</option>
                <option value={45}>45 minutos (Padrão)</option>
                <option value={60}>60 minutos (1 hora)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" type="button" onClick={() => setIsSlotModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" isLoading={isSavingSlots}>Publicar</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(rescheduleTarget)} onClose={() => setRescheduleTarget(null)}
        title="Remarcar aula" description="A nova data será registrada e o evento ficará marcado como remarcado.">
        <form onSubmit={handleRescheduleBooking} className="space-y-4">
          <Input label="Nova data e horário" type="datetime-local" value={rescheduledStart}
            onChange={(event) => setRescheduledStart(event.target.value)} required />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setRescheduleTarget(null)}>Cancelar</Button>
            <Button type="submit" isLoading={isRescheduling}>Salvar novo horário</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
