import React, { useState, useEffect } from 'react';
import { CalendarClock, Clock, Video } from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { useAuth } from '../auth/AuthContext';
import { Booking } from '../../shared/types';
import { bookSlot, cancelBooking, errorText, getOpenSlots, OpenSlot } from '../../services/schedulingService';
import { Button } from '../../shared/design-system/Button';
import { Card, CardHeader } from '../../shared/design-system/Card';
import { Badge } from '../../shared/design-system/Badge';
import { Modal } from '../../shared/design-system/Modal';
import { useToast } from '../../shared/design-system/Toast';

const STATUS_LABELS: Record<Booking['status'], string> = {
  pending: 'Pendente', confirmed: 'Confirmada', cancelled: 'Cancelada', completed: 'Realizada', failed: 'Falhou',
};
const minutes = (slot: { startAt: string; endAt: string }) =>
  Math.round((new Date(slot.endAt).getTime() - new Date(slot.startAt).getTime()) / 60000);

export const StudentBookingView: React.FC = () => {
  const { currentUser } = useAuth();
  const studentId = currentUser?.uid || '';

  const [teacherName, setTeacherName] = useState('');
  const [availableSlots, setAvailableSlots] = useState<OpenSlot[]>([]);
  const [myBookings, setMyBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);

  // Booking Modal
  const [selectedSlot, setSelectedSlot] = useState<OpenSlot | null>(null);
  const [bookingNotes, setBookingNotes] = useState('');
  const [isBooking, setIsBooking] = useState(false);

  const { success, error } = useToast();

  const loadSlots = async () => {
    try {
      const result = await getOpenSlots({});
      setTeacherName(result.teacherName);
      setAvailableSlots(result.slots);
    } catch (e) {
      console.error('Failed to load open slots:', e);
      error('Não foi possível carregar os horários', errorText(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!studentId) return undefined;
    void loadSlots();
    return onSnapshot(
      query(collection(db, 'bookings'), where('studentId', '==', studentId)),
      (snapshot) => setMyBookings(snapshot.docs
        .map((item) => ({ ...item.data(), id: item.id } as Booking))
        .sort((a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime())),
      (e) => error('Não foi possível carregar suas aulas', e.message)
    );
  }, [studentId]);

  const handleConfirmBooking = async () => {
    if (!selectedSlot) return;
    try {
      setIsBooking(true);
      await bookSlot({ slotId: selectedSlot.id, notes: bookingNotes });
      success('Aula agendada com sucesso!', 'Os detalhes estão em “Minhas Aulas Marcadas”.');
    } catch (err) {
      error('Não foi possível agendar', errorText(err));
    } finally {
      setIsBooking(false);
      setSelectedSlot(null);
      setBookingNotes('');
      void loadSlots();
    }
  };

  const handleCancelBooking = async (b: Booking) => {
    if (!window.confirm('Cancelar esta aula? O horário voltará a ficar disponível.')) return;
    try {
      await cancelBooking({ bookingId: b.id });
      success('Aula cancelada', 'O horário foi liberado.');
      void loadSlots();
    } catch (err) {
      error('Erro ao cancelar reserva', errorText(err));
    }
  };

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div>
        <h1 className="text-xl font-bold text-slate-900 tracking-tight">Agendamento de Aulas Individuais</h1>
        <p className="text-xs text-slate-500 mt-1">
          {teacherName
            ? `Reserve sessões de conversação com ${teacherName}.`
            : 'Para agendar aulas, escolha um professor no menu Professores e aguarde o aceite.'}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Available Slots */}
        <div className="lg:col-span-2 space-y-4">
          <Card>
            <CardHeader
              title={teacherName ? `Horários Disponíveis de ${teacherName}` : 'Horários disponíveis'}
              subtitle="Ao reservar, o horário fica bloqueado para os outros alunos"
              icon={<Clock className="w-5 h-5 text-blue-600" />}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              {availableSlots.length > 0 ? (
                availableSlots.map((slot) => {
                  const startDate = new Date(slot.startAt);
                  const endDate = new Date(slot.endAt);
                  return (
                    <div
                      key={slot.id}
                      className="p-4 rounded-xl border border-slate-200 bg-white hover:border-blue-400 hover:shadow-md transition-all flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-bold text-slate-900">
                            {startDate.toLocaleDateString('pt-BR', {
                              weekday: 'short',
                              day: 'numeric',
                              month: 'short',
                            })}
                          </span>
                          <Badge variant="emerald" size="sm">
                            {minutes(slot)} min
                          </Badge>
                        </div>
                        <p className="text-sm font-bold text-blue-700 font-mono">
                          {startDate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} -{' '}
                          {endDate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                        </p>
                        <p className="text-[11px] text-slate-400 mt-1">Fuso: {slot.timezone || 'Brasília'}</p>
                      </div>

                      <Button
                        size="sm"
                        className="w-full mt-4"
                        onClick={() => setSelectedSlot(slot)}
                      >
                        Reservar este Horário
                      </Button>
                    </div>
                  );
                })
              ) : (
                <div className="col-span-full py-12 text-center text-slate-400 text-xs">
                  {loading
                    ? 'Consultando disponibilidade...'
                    : teacherName
                      ? 'Nenhum horário em aberto no momento.'
                      : 'Nenhum professor foi vinculado à sua conta.'}
                </div>
              )}
            </div>
          </Card>
        </div>

        {/* My Scheduled Lessons */}
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Minhas Aulas Marcadas"
              subtitle="Histórico e próximas sessões"
              icon={<CalendarClock className="w-5 h-5 text-emerald-600" />}
            />

            <div className="space-y-3">
              {myBookings.length > 0 ? (
                myBookings.map((b) => (
                  <div
                    key={b.id}
                    className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                      b.status === 'confirmed'
                        ? 'border-emerald-200 bg-emerald-50/40'
                        : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">
                        {new Date(b.startAt).toLocaleDateString('pt-BR', {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'numeric',
                        })}
                      </span>
                      <Badge variant={b.status === 'confirmed' ? 'emerald' : 'slate'} size="sm">
                        {STATUS_LABELS[b.status]}
                      </Badge>
                    </div>

                    <p className="font-semibold text-blue-800">
                      {new Date(b.startAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} -{' '}
                      {new Date(b.endAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                    </p>

                    {b.status === 'confirmed' && new Date(b.endAt).getTime() > Date.now() && (
                      <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between">
                        {b.zoomJoinUrl || b.meetUrl ? (
                          <a
                            href={b.zoomJoinUrl || b.meetUrl || undefined}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-bold text-blue-700 hover:text-blue-900"
                          >
                            <Video className="w-3.5 h-3.5" /> Entrar na aula
                          </a>
                        ) : <span />}
                        <button
                          onClick={() => handleCancelBooking(b)}
                          className="text-[11px] text-rose-600 hover:underline"
                        >
                          Cancelar
                        </button>
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <p className="text-center py-6 text-slate-400 text-xs">
                  Você ainda não possui aulas marcadas.
                </p>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Modal: Confirm Booking */}
      <Modal
        isOpen={Boolean(selectedSlot)}
        onClose={() => setSelectedSlot(null)}
        title="Confirmar Reserva de Aula de Inglês"
        description={teacherName ? `Sessão individual com ${teacherName}.` : 'Sessão individual.'}
      >
        {selectedSlot && (
          <div className="space-y-4 text-xs">
            <div className="p-3 bg-blue-50 rounded-xl border border-blue-200 space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700">Data e Horário</span>
              <p className="font-bold text-slate-900 text-sm">
                {new Date(selectedSlot.startAt).toLocaleDateString('pt-BR', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}{' '}
                às{' '}
                {new Date(selectedSlot.startAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
              </p>
              <p className="text-slate-600 text-[11px]">Duração: {minutes(selectedSlot)} minutos</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tópico ou Foco Desejado para a Aula (opcional)
              </label>
              <textarea
                rows={3}
                value={bookingNotes}
                onChange={(e) => setBookingNotes(e.target.value)}
                placeholder="Ex: Gostaria de revisar meu vocabulário para a apresentação de resultados trimestrais..."
                className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900"
              />
            </div>

            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-500">
              Quando o professor tem a conta Google conectada, você e ele recebem a confirmação por e-mail.
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setSelectedSlot(null)}>
                Voltar
              </Button>
              <Button onClick={handleConfirmBooking} isLoading={isBooking}>
                Confirmar Agendamento
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
