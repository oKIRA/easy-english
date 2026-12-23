import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { deleteRecord } from '../../services/adminService';
import { errorText } from '../../services/schedulingService';
import { Button } from '../../shared/design-system/Button';
import { Card } from '../../shared/design-system/Card';
import { Input } from '../../shared/design-system/Input';
import { Modal } from '../../shared/design-system/Modal';
import { useToast } from '../../shared/design-system/Toast';

const PAGE_SIZE = 500;
const COLLECTIONS: Record<string, string> = {
  courses: 'Cursos (com módulos, aulas e materiais)',
  modules: 'Módulos (com aulas)',
  lessons: 'Aulas de cursos',
  learningAssets: 'Materiais de cursos',
  studentMaterials: 'Materiais enviados a alunos',
  studentFeedback: 'Devolutivas a alunos',
  studentQuestions: 'Perguntas de alunos',
  studentDashboards: 'Dashboards de alunos',
  studentProgress: 'Marcações de aulas feitas',
  assessments: 'Atividades (com respostas)',
  assessmentResults: 'Respostas e notas',
  bookings: 'Aulas agendadas',
  availabilitySlots: 'Horários da agenda',
  teacherStudentRelationships: 'Vínculos aluno-professor',
  linkRequests: 'Pedidos de vínculo',
  mediaAssets: 'Registros de vídeo',
  teacherProfiles: 'Perfis de professor',
  studentProfiles: 'Perfis de aluno',
  integrationConnections: 'Integrações',
  calendarEvents: 'Eventos de calendário',
  notifications: 'Notificações',
  storageQuotas: 'Cotas de armazenamento',
  userInvitations: 'Convites',
  auditLogs: 'Logs de auditoria',
};

interface Row { id: string; title: string; detail: string }

function describe(id: string, data: Record<string, unknown>, names: Map<string, string>): Row {
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  const person = (value: unknown) => names.get(text(value)) || '';
  const when = text(data.startAt) && new Date(text(data.startAt)).toLocaleString('pt-BR');
  const people = [
    person(data.teacherId) && `Professor: ${person(data.teacherId)}`,
    person(data.studentId) && `Aluno: ${person(data.studentId)}`,
    person(data.userId) && `Usuário: ${person(data.userId)}`,
  ].filter(Boolean).join(' · ');
  return {
    id,
    title: text(data.title) || text(data.name) || when || text(data.content).slice(0, 80) || text(data.question).slice(0, 80)
      || text(data.studentEmail) || text(data.action) || text(data.provider) || names.get(id) || id,
    detail: [people, text(data.status), id].filter(Boolean).join(' · '),
  };
}

export const AdminDataView: React.FC = () => {
  const [selected, setSelected] = useState('courses');
  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState<Row | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const { success, error } = useToast();

  useEffect(() => {
    let active = true;
    setLoading(true);
    setRows([]);
    Promise.all([getDocs(query(collection(db, selected), limit(PAGE_SIZE))), getDocs(collection(db, 'users'))])
      .then(([records, users]) => {
        if (!active) return;
        const names = new Map(users.docs.map((user) => [user.id, String(user.data().name || user.data().email || '')]));
        setRows(records.docs.map((record) => describe(record.id, record.data(), names)));
      })
      .catch((loadError) => { if (active) error('Não foi possível carregar os registros', errorText(loadError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [selected, error]);

  const handleDelete = async () => {
    if (!target) return;
    try {
      setIsDeleting(true);
      const deleted = await deleteRecord({ collection: selected, id: target.id });
      setRows((previous) => previous.filter((row) => row.id !== target.id));
      setTarget(null);
      success('Excluído', `${deleted} registro(s) apagado(s).`);
    } catch (deleteError) {
      error('Não foi possível excluir', errorText(deleteError));
    } finally {
      setIsDeleting(false);
    }
  };

  const term = search.trim().toLowerCase();
  const visible = rows.filter((row) => `${row.title} ${row.detail}`.toLowerCase().includes(term));

  return (
    <div className="space-y-6 text-left">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Excluir dados</h1>
        <p className="mt-1 text-xs text-slate-500">
          Apague qualquer registro da plataforma. Para excluir professores e alunos, use “Usuários e permissões”.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <select aria-label="Tipo de registro" value={selected} onChange={(event) => setSelected(event.target.value)}
          className="rounded-lg border border-slate-300 bg-white p-2 text-xs">
          {Object.entries(COLLECTIONS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <Input placeholder="Buscar..." value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      <Card>
        {visible.length ? (
          <ul className="divide-y divide-slate-100">
            {visible.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-900">{row.title}</p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500">{row.detail}</p>
                </div>
                <button type="button" onClick={() => setTarget(row)} aria-label={`Excluir ${row.title}`} title="Excluir"
                  className="shrink-0 rounded p-1.5 text-slate-400 hover:text-rose-600">
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-8 text-center text-xs text-slate-400">{loading ? 'Carregando...' : 'Nenhum registro.'}</p>
        )}
        {rows.length === PAGE_SIZE && (
          <p className="pt-3 text-center text-[11px] text-slate-400">Mostrando os primeiros {PAGE_SIZE} registros.</p>
        )}
      </Card>
      <Modal isOpen={Boolean(target)} onClose={() => !isDeleting && setTarget(null)} title="Excluir registro?"
        description="Esta operação não pode ser desfeita.">
        <p className="text-sm text-slate-600">
          <strong>{target?.title}</strong> será apagado de “{COLLECTIONS[selected]}”.
          {selected === 'bookings' && ' Se a aula ainda não aconteceu, professor e aluno serão avisados.'}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setTarget(null)} disabled={isDeleting}>Cancelar</Button>
          <Button variant="destructive" onClick={handleDelete} isLoading={isDeleting}>Excluir</Button>
        </div>
      </Modal>
    </div>
  );
};
