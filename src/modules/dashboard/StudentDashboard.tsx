import React, { useEffect, useState } from 'react';
import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { collection, doc, getDocs, onSnapshot, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { errorText } from '../../services/schedulingService';
import { DashboardItem } from '../../shared/types';
import { Badge } from '../../shared/design-system/Badge';
import { Button } from '../../shared/design-system/Button';
import { Card } from '../../shared/design-system/Card';
import { Input } from '../../shared/design-system/Input';
import { useToast } from '../../shared/design-system/Toast';
import { accentOf, AppearancePicker, DashboardCover } from './appearance';
import { lessonKey, useStudentProgress } from './studentProgress';

type Filter = 'all' | 'pending' | 'done';
interface Entry { key: string; title: string; url?: string; removableId?: string }
interface Group { title: string; entries: Entry[] }

const isWebLink = (url?: string) => Boolean(url && /^https?:\/\//i.test(url));

/** Aulas publicadas do professor, agrupadas por curso. */
async function loadLessonGroups(teacherId: string): Promise<Group[]> {
  const courses = await getDocs(query(
    collection(db, 'courses'), where('teacherId', '==', teacherId), where('status', '==', 'published')
  ));
  const groups = await Promise.all(courses.docs.map(async (course) => {
    const lessons = await getDocs(query(
      collection(db, 'lessons'), where('courseId', '==', course.id), where('status', '==', 'published')
    ));
    return {
      title: String(course.data().title || 'Curso'),
      entries: lessons.docs
        .sort((left, right) => (left.data().order || 0) - (right.data().order || 0))
        .map((lesson) => ({ key: lessonKey(lesson.id), title: String(lesson.data().title || 'Aula') })),
    };
  }));
  return groups.filter((group) => group.entries.length);
}

interface StudentDashboardProps {
  studentId: string;
  studentName: string;
  teacherId: string;
  /** Professor edita o conteúdo; aluno marca o que já fez. */
  mode: 'teacher' | 'student';
}

export const StudentDashboard: React.FC<StudentDashboardProps> = ({ studentId, studentName, teacherId, mode }) => {
  const [message, setMessage] = useState('');
  const [draftMessage, setDraftMessage] = useState('');
  const [items, setItems] = useState<DashboardItem[]>([]);
  const [lessonGroups, setLessonGroups] = useState<Group[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [newItem, setNewItem] = useState({ section: '', title: '', url: '' });
  const [isSaving, setIsSaving] = useState(false);
  const { done, setItemDone, appearance, saveAppearance, progressError } = useStudentProgress(studentId);
  const { success, error } = useToast();

  useEffect(() => {
    setMessage('');
    setDraftMessage('');
    setItems([]);
    return onSnapshot(doc(db, 'studentDashboards', studentId), (snapshot) => {
      const data = snapshot.data();
      setMessage(data?.message || '');
      setDraftMessage(data?.message || '');
      setItems(data?.items || []);
    }, (loadError) => error('Não foi possível carregar o dashboard', loadError.message));
  }, [studentId, error]);

  useEffect(() => {
    let active = true;
    setLessonGroups([]);
    if (teacherId) {
      loadLessonGroups(teacherId)
        .then((groups) => { if (active) setLessonGroups(groups); })
        .catch((loadError) => { if (active) error('Não foi possível carregar as aulas', errorText(loadError)); });
    }
    return () => { active = false; };
  }, [teacherId, error]);

  const save = async (changes: { message?: string; items?: DashboardItem[] }, notice: string) => {
    try {
      setIsSaving(true);
      await setDoc(doc(db, 'studentDashboards', studentId),
        { studentId, teacherId, ...changes, updatedAt: serverTimestamp() }, { merge: true });
      success(notice);
      return true;
    } catch (saveError) {
      error('Não foi possível salvar o dashboard', errorText(saveError));
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleAdd = async (event: React.FormEvent) => {
    event.preventDefault();
    const url = newItem.url.trim();
    if (url && !isWebLink(url)) {
      error('O link precisa começar com http:// ou https://');
      return;
    }
    const item: DashboardItem = {
      id: crypto.randomUUID(), section: newItem.section.trim() || 'Atividades', title: newItem.title.trim(), url,
    };
    if (item.title && await save({ items: [...items, item] }, 'Item adicionado')) {
      setNewItem({ section: newItem.section, title: '', url: '' });
    }
  };

  const handleToggle = async (key: string, isDone: boolean) => {
    try {
      await setItemDone(key, isDone);
    } catch (toggleError) {
      error('Não foi possível salvar a marcação', errorText(toggleError));
    }
  };

  const customGroups = [...new Set(items.map((item) => item.section))].map((section) => ({
    title: section,
    entries: items.filter((item) => item.section === section)
      .map((item) => ({ key: `item-${item.id}`, title: item.title, url: item.url, removableId: item.id })),
  }));
  const groups: Group[] = [...customGroups, ...lessonGroups];
  const all = groups.flatMap((group) => group.entries);
  const doneCount = all.filter((entry) => done[entry.key]).length;
  const percent = all.length ? Math.round((doneCount / all.length) * 100) : 0;
  const shown = groups
    .map((group) => ({
      ...group,
      entries: group.entries.filter((entry) => filter === 'all' || Boolean(done[entry.key]) === (filter === 'done')),
    }))
    .filter((group) => group.entries.length);

  return (
    <div className="space-y-5">
      <Card>
        <DashboardCover appearance={appearance} />
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Dashboard de {studentName || 'aluno'}</h2>
            <p className="mt-1 text-xs text-slate-500">{doneCount} de {all.length} concluídas</p>
          </div>
          <span className="text-2xl font-bold text-slate-900">{percent}%</span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Progresso"
          aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full transition-all" style={{ width: `${percent}%`, backgroundColor: accentOf(appearance) }} />
        </div>
        {mode === 'student' && message && (
          <p className="mt-4 whitespace-pre-wrap rounded-lg bg-blue-50 p-3 text-sm text-blue-950">{message}</p>
        )}
        {progressError && <p className="mt-3 text-xs text-rose-700">Não foi possível carregar as marcações: {progressError}</p>}
        {mode === 'student' && <AppearancePicker studentId={studentId} appearance={appearance} onSave={saveAppearance} />}
      </Card>

      {mode === 'teacher' && (
        <Card className="space-y-4">
          <div>
            <label htmlFor="dashboard-message" className="mb-1 block text-xs font-semibold text-slate-700">Recado para o aluno</label>
            <textarea id="dashboard-message" rows={3} maxLength={3000} value={draftMessage}
              onChange={(event) => setDraftMessage(event.target.value)}
              className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900"
              placeholder="Metas, orientações ou foco da semana" />
            <Button size="sm" variant="outline" className="mt-2" disabled={isSaving || draftMessage === message}
              onClick={() => void save({ message: draftMessage.trim() }, 'Recado salvo')}>Salvar recado</Button>
          </div>
          <form onSubmit={handleAdd} className="grid items-end gap-3 border-t border-slate-100 pt-4 sm:grid-cols-4">
            <Input label="Seção" placeholder="Ex.: Semana 1" value={newItem.section} maxLength={80}
              onChange={(event) => setNewItem({ ...newItem, section: event.target.value })} />
            <Input label="Aula ou tarefa" value={newItem.title} maxLength={200} required
              onChange={(event) => setNewItem({ ...newItem, title: event.target.value })} />
            <Input label="Link (opcional)" type="url" value={newItem.url} maxLength={1000}
              onChange={(event) => setNewItem({ ...newItem, url: event.target.value })} />
            <Button type="submit" isLoading={isSaving} leftIcon={<Plus className="h-3.5 w-3.5" />}>Adicionar</Button>
          </form>
        </Card>
      )}

      <div className="flex gap-2">
        {([['all', 'Todas'], ['pending', 'A fazer'], ['done', 'Feitas']] as const).map(([id, label]) => (
          <Button key={id} size="sm" variant={filter === id ? 'primary' : 'outline'} aria-pressed={filter === id}
            onClick={() => setFilter(id)}>{label}</Button>
        ))}
      </div>

      {shown.map((group, index) => (
        <Card key={`${group.title}-${index}`}>
          <h3 className="mb-2 text-sm font-bold text-slate-900">{group.title}</h3>
          <ul className="divide-y divide-slate-100">
            {group.entries.map((entry) => {
              const doneAt = done[entry.key];
              return (
                <li key={entry.key} className="flex items-center justify-between gap-3 py-2.5">
                  <label className={`flex min-w-0 items-center gap-3 text-xs ${mode === 'student' ? 'cursor-pointer' : ''}`}>
                    <input type="checkbox" checked={Boolean(doneAt)} disabled={mode !== 'student'}
                      onChange={(event) => void handleToggle(entry.key, event.target.checked)}
                      className="h-4 w-4 shrink-0" style={{ accentColor: accentOf(appearance) }} />
                    <span className={doneAt ? 'text-slate-400 line-through' : 'font-semibold text-slate-900'}>{entry.title}</span>
                  </label>
                  <div className="flex shrink-0 items-center gap-2">
                    {isWebLink(entry.url) && (
                      <a href={entry.url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${entry.title}`}
                        className="p-1 text-blue-600 hover:text-blue-800"><ExternalLink className="h-4 w-4" /></a>
                    )}
                    <Badge size="sm" variant={doneAt ? 'emerald' : 'slate'}>
                      {doneAt ? `Feita em ${new Date(doneAt).toLocaleDateString('pt-BR')}` : 'A fazer'}
                    </Badge>
                    {mode === 'teacher' && entry.removableId && (
                      <button type="button" aria-label={`Remover ${entry.title}`} title="Remover" disabled={isSaving}
                        onClick={() => void save({ items: items.filter((item) => item.id !== entry.removableId) }, 'Item removido')}
                        className="p-1 text-slate-400 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
      {!shown.length && (
        <Card className="py-10 text-center text-xs text-slate-500">
          {all.length ? 'Nada nesta lista.' : 'Nenhuma aula ou tarefa no dashboard ainda.'}
        </Card>
      )}
    </div>
  );
};
