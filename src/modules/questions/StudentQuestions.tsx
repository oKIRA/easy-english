import React, { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { addDoc, collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { errorText } from '../../services/schedulingService';
import { Badge } from '../../shared/design-system/Badge';
import { Button } from '../../shared/design-system/Button';
import { Card } from '../../shared/design-system/Card';
import { useToast } from '../../shared/design-system/Toast';
import { StudentQuestion } from '../../shared/types';

/** Perguntas do aluno ao professor; `title` é o material de que ele está falando, se houver. */
export const StudentQuestions: React.FC<{
  studentId: string;
  studentName: string;
  teacherId: string;
  title: string;
  onTitleChange: (title: string) => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}> = ({ studentId, studentName, teacherId, title, onTitleChange, inputRef }) => {
  const [questions, setQuestions] = useState<StudentQuestion[]>([]);
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const { success, error } = useToast();

  useEffect(() => onSnapshot(
    query(collection(db, 'studentQuestions'), where('studentId', '==', studentId)),
    (snapshot) => setQuestions(snapshot.docs.map((item) => ({ ...item.data(), id: item.id } as StudentQuestion))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))),
    (loadError) => error('Não foi possível carregar suas perguntas', errorText(loadError)),
  ), [studentId, error]);

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    try {
      setIsSending(true);
      await addDoc(collection(db, 'studentQuestions'), {
        studentId, studentName: studentName.slice(0, 200) || 'Aluno', teacherId, title: title.slice(0, 300),
        question: text.trim(), answer: '', status: 'open', createdAt: new Date().toISOString(),
      });
      setText('');
      onTitleChange('');
      success('Pergunta enviada', 'Seu professor foi avisado.');
    } catch (sendError) {
      error('Não foi possível enviar a pergunta', errorText(sendError));
    } finally {
      setIsSending(false);
    }
  };

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-bold text-slate-900">Perguntas ao professor</h2>
      <Card>
        <form onSubmit={handleSend} className="space-y-3">
          {title && (
            <p className="flex items-center justify-between gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-900">
              <span className="min-w-0 truncate">Sobre: <strong>{title}</strong></span>
              <button type="button" onClick={() => onTitleChange('')} className="shrink-0 font-semibold hover:underline">Remover</button>
            </p>
          )}
          <textarea ref={inputRef} aria-label="Sua pergunta" rows={3} maxLength={2000} required value={text}
            onChange={(event) => setText(event.target.value)} placeholder="Escreva sua dúvida para o professor..."
            className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900" />
          <div className="flex justify-end">
            <Button type="submit" size="sm" isLoading={isSending} leftIcon={<Send className="h-3.5 w-3.5" />}>Enviar pergunta</Button>
          </div>
        </form>
      </Card>
      {questions.map((item) => (
        <Card key={item.id}>
          <div className="flex items-start justify-between gap-3">
            <p className="min-w-0 whitespace-pre-wrap break-words text-xs font-semibold text-slate-900">{item.question}</p>
            <Badge variant={item.status === 'open' ? 'amber' : 'emerald'} size="sm" className="shrink-0">
              {item.status === 'open' ? 'Aguardando' : 'Respondida'}
            </Badge>
          </div>
          <p className="mt-1 text-[10px] text-slate-500">
            {item.title && `Sobre: ${item.title} · `}{new Date(item.createdAt).toLocaleString('pt-BR')}
          </p>
          {item.answer && (
            <div className="mt-3 rounded-lg bg-emerald-50 p-3">
              <p className="text-[11px] font-semibold text-emerald-900">Resposta do professor</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-xs text-slate-800">{item.answer}</p>
            </div>
          )}
        </Card>
      ))}
    </section>
  );
};
