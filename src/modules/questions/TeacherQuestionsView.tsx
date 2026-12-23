import React, { useState } from 'react';
import { Send } from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { errorText } from '../../services/schedulingService';
import { Badge } from '../../shared/design-system/Badge';
import { Button } from '../../shared/design-system/Button';
import { Card } from '../../shared/design-system/Card';
import { useToast } from '../../shared/design-system/Toast';
import { StudentQuestion } from '../../shared/types';

const QuestionCard: React.FC<{ item: StudentQuestion }> = ({ item }) => {
  const [answer, setAnswer] = useState(item.answer);
  const [isEditing, setIsEditing] = useState(item.status === 'open');
  const [isSaving, setIsSaving] = useState(false);
  const { success, error } = useToast();

  const handleAnswer = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!answer.trim()) return;
    try {
      setIsSaving(true);
      await updateDoc(doc(db, 'studentQuestions', item.id), {
        answer: answer.trim(), status: 'answered', answeredAt: new Date().toISOString(),
      });
      setIsEditing(false);
      success('Resposta enviada', `${item.studentName} já pode ver.`);
    } catch (saveError) {
      error('Não foi possível enviar a resposta', errorText(saveError));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card className={item.status === 'open' ? 'border-l-4 border-l-rose-500' : ''}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold text-slate-900">{item.studentName}</p>
        <Badge variant={item.status === 'open' ? 'rose' : 'emerald'} size="sm">
          {item.status === 'open' ? 'Aguardando resposta' : 'Respondida'}
        </Badge>
      </div>
      <p className="mt-0.5 text-[10px] text-slate-500">
        {item.title && `Sobre: ${item.title} · `}{new Date(item.createdAt).toLocaleString('pt-BR')}
      </p>
      <p className="mt-3 whitespace-pre-wrap break-words text-sm text-slate-800">{item.question}</p>

      {isEditing ? (
        <form onSubmit={handleAnswer} className="mt-3 space-y-2">
          <textarea aria-label={`Resposta para ${item.studentName}`} rows={3} maxLength={5000} required
            value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder="Escreva sua resposta..."
            className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900" />
          <div className="flex justify-end">
            <Button type="submit" size="sm" isLoading={isSaving} leftIcon={<Send className="h-3.5 w-3.5" />}>Responder</Button>
          </div>
        </form>
      ) : (
        <div className="mt-3 rounded-lg bg-slate-50 p-3">
          <p className="whitespace-pre-wrap break-words text-xs text-slate-700">{item.answer}</p>
          <button type="button" onClick={() => setIsEditing(true)}
            className="mt-2 text-[11px] font-semibold text-blue-700 hover:underline">Editar resposta</button>
        </div>
      )}
    </Card>
  );
};

export const TeacherQuestionsView: React.FC<{ questions: StudentQuestion[] }> = ({ questions }) => {
  const open = questions.filter((item) => item.status === 'open');
  const answered = questions.filter((item) => item.status !== 'open');
  return (
    <div className="space-y-6 text-left">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Perguntas dos alunos</h1>
        <p className="mt-1 text-xs text-slate-500">As perguntas chegam aqui na hora. O aluno vê a resposta no menu dele.</p>
      </div>
      <section className="space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Para responder ({open.length})</h2>
        {open.map((item) => <QuestionCard key={item.id} item={item} />)}
        {!open.length && (
          <p className="rounded-xl border border-dashed border-slate-300 py-8 text-center text-xs text-slate-500">
            Nenhuma pergunta esperando resposta.
          </p>
        )}
      </section>
      {answered.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-900">Respondidas ({answered.length})</h2>
          {answered.map((item) => <QuestionCard key={item.id} item={item} />)}
        </section>
      )}
    </div>
  );
};
