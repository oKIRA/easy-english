import React, { useEffect, useState } from 'react';
import { getTeachers, LinkRequest, requestTeacher, TeacherOption } from '../../services/linkService';
import { errorText } from '../../services/schedulingService';
import { Badge } from '../../shared/design-system/Badge';
import { Button } from '../../shared/design-system/Button';
import { Card, CardHeader } from '../../shared/design-system/Card';
import { Input } from '../../shared/design-system/Input';
import { Modal } from '../../shared/design-system/Modal';
import { useToast } from '../../shared/design-system/Toast';

export const TeacherDirectory: React.FC<{ currentTeacherId?: string; requests: LinkRequest[] }> = ({ currentTeacherId, requests }) => {
  const [teachers, setTeachers] = useState<TeacherOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<TeacherOption | null>(null);
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const { success, error } = useToast();

  useEffect(() => {
    let active = true;
    getTeachers({})
      .then((result) => { if (active) setTeachers(result.teachers); })
      .catch((loadError) => { if (active) error('Não foi possível carregar os professores', errorText(loadError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [error]);

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    try {
      setIsSending(true);
      await requestTeacher({ teacherId: selected.id, message });
      success('Pedido enviado', `${selected.name} vai aceitar ou recusar.`);
      setSelected(null);
      setMessage('');
    } catch (sendError) {
      error('Não foi possível enviar o pedido', errorText(sendError));
    } finally {
      setIsSending(false);
    }
  };

  const options = teachers.filter((teacher) => teacher.id !== currentTeacherId);
  return (
    <Card>
      <CardHeader title={currentTeacherId ? 'Outros professores' : 'Escolha seu professor'}
        subtitle="Envie um pedido e aguarde a resposta" />
      {options.length ? (
        <ul className="divide-y divide-slate-100">
          {options.map((teacher) => (
            <li key={teacher.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">{teacher.name}</p>
                {teacher.bio && <p className="mt-0.5 text-xs text-slate-500">{teacher.bio}</p>}
                <div className="mt-1 flex flex-wrap gap-1">
                  {teacher.specialties.map((item) => <Badge key={item} variant="slate" size="sm">{item}</Badge>)}
                </div>
              </div>
              {requests.some((request) => request.teacherId === teacher.id)
                ? <Badge variant="amber" size="sm">Pedido pendente</Badge>
                : <Button size="sm" variant="outline" onClick={() => setSelected(teacher)}>Pedir para ser aluno</Button>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-5 text-center text-xs text-slate-500">
          {loading ? 'Carregando professores...' : 'Nenhum professor disponível no momento.'}
        </p>
      )}
      <Modal isOpen={Boolean(selected)} onClose={() => !isSending && setSelected(null)}
        title={`Pedir para ser aluno de ${selected?.name || ''}`} description="O professor pode aceitar ou recusar.">
        <form onSubmit={handleSend} className="space-y-4">
          {currentTeacherId && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Se o pedido for aceito, este professor substitui o atual. Cancele antes as aulas que não quiser manter.
            </p>
          )}
          <Input label="Mensagem (opcional)" value={message} maxLength={500} onChange={(event) => setMessage(event.target.value)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setSelected(null)} disabled={isSending}>Voltar</Button>
            <Button type="submit" isLoading={isSending}>Enviar pedido</Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
};
