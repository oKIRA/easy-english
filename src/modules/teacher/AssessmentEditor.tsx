import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { errorText } from '../../services/schedulingService';
import { Button } from '../../shared/design-system/Button';
import { Input } from '../../shared/design-system/Input';
import { Modal } from '../../shared/design-system/Modal';
import { useToast } from '../../shared/design-system/Toast';
import { Assessment, AssessmentQuestion } from '../../shared/types';
import { buildAssessment, DraftQuestion, newQuestion } from './assessmentDraft';

const MAX_OPTIONS = 5;
const field = 'w-full rounded-lg border border-slate-300 bg-white p-2 text-xs text-slate-900';

const toDraft = (question: AssessmentQuestion, correctAnswer: string): DraftQuestion => ({
  id: question.id,
  prompt: question.prompt,
  isOpen: question.type === 'open_text',
  options: question.options?.length ? question.options : ['', ''],
  correct: Math.max(0, (question.options || []).indexOf(correctAnswer)),
  points: question.points,
});

/** Cria ou edita. O gabarito vai para assessmentKeys, que o aluno não consegue ler. */
export const AssessmentEditor: React.FC<{
  teacherId: string;
  assessment: Assessment | null;
  onClose: () => void;
  onSaved: (assessment: Assessment) => void;
}> = ({ teacherId, assessment, onClose, onSaved }) => {
  const [title, setTitle] = useState(assessment?.title || '');
  const [description, setDescription] = useState(assessment?.description || '');
  const [isPublished, setIsPublished] = useState(assessment?.status !== 'draft');
  const [questions, setQuestions] = useState<DraftQuestion[] | null>(assessment ? null : [newQuestion()]);
  const [isSaving, setIsSaving] = useState(false);
  const { success, error } = useToast();

  useEffect(() => {
    if (!assessment) return;
    getDoc(doc(db, 'assessmentKeys', assessment.id))
      .then((snapshot) => {
        const answers = snapshot.data()?.answers || {};
        setQuestions((assessment.questions || []).map((question) => toDraft(question, answers[question.id])));
      })
      .catch((loadError) => {
        error('Não foi possível abrir a avaliação', errorText(loadError));
        onClose();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assessment?.id]);

  const change = (index: number, patch: Partial<DraftQuestion>) =>
    setQuestions((current) => current!.map((question, i) => (i === index ? { ...question, ...patch } : question)));

  const removeOption = (index: number, optionIndex: number) => {
    const { options, correct } = questions![index];
    change(index, {
      options: options.filter((_, i) => i !== optionIndex),
      correct: correct === optionIndex ? 0 : correct > optionIndex ? correct - 1 : correct,
    });
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    const built = buildAssessment(questions || []);
    if ('problem' in built) {
      error('Confira a avaliação', built.problem);
      return;
    }
    try {
      setIsSaving(true);
      const now = new Date().toISOString();
      const saved: Assessment = {
        id: assessment?.id || `assessment-${Date.now()}`,
        teacherId: assessment?.teacherId || teacherId,
        title: title.trim(),
        description: description.trim(),
        assessmentType: built.questions.some((question) => question.type === 'open_text') ? 'essay' : 'quiz',
        maxScore: built.maxScore,
        questions: built.questions,
        status: isPublished ? 'published' : 'draft',
        createdAt: assessment?.createdAt || now,
        updatedAt: now,
      };
      const batch = writeBatch(db);
      batch.set(doc(db, 'assessments', saved.id), {
        ...saved, createdAt: assessment?.createdAt || serverTimestamp(), updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'assessmentKeys', saved.id), {
        teacherId: saved.teacherId, assessmentId: saved.id, answers: built.answers,
      });
      await batch.commit();
      onSaved(saved);
      onClose();
      success(assessment ? 'Avaliação atualizada' : 'Avaliação criada',
        isPublished ? 'Seus alunos já podem responder.' : 'Ficou em rascunho: os alunos ainda não veem.');
    } catch (saveError) {
      error('Não foi possível salvar a avaliação', errorText(saveError));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} maxWidth="2xl" title={assessment ? 'Editar avaliação' : 'Nova avaliação'}
      description="Múltipla escolha é corrigida sozinha. Resposta escrita espera a sua correção.">
      {questions ? (
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <Input label="Título" value={title} onChange={(event) => setTitle(event.target.value)} required />
          <label className="block font-semibold text-slate-800">
            Instruções (opcional)
            <textarea rows={2} value={description} onChange={(event) => setDescription(event.target.value)}
              className={`${field} mt-1 font-normal`} />
          </label>

          {questions.map((question, index) => (
            <fieldset key={question.id} className="space-y-3 rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-bold text-slate-900">Pergunta {index + 1}</h4>
                {questions.length > 1 && (
                  <button type="button" onClick={() => setQuestions(questions.filter((_, i) => i !== index))}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-1 font-semibold text-rose-600 hover:bg-rose-50">
                    <Trash2 className="h-3.5 w-3.5" /> Remover
                  </button>
                )}
              </div>
              <textarea aria-label={`Enunciado da pergunta ${index + 1}`} rows={2} required value={question.prompt}
                onChange={(event) => change(index, { prompt: event.target.value })} placeholder="Escreva a pergunta" className={field} />
              <div className="grid grid-cols-2 gap-3">
                <label className="font-semibold text-slate-700">
                  Tipo
                  <select value={question.isOpen ? 'open' : 'choice'} className={`${field} mt-1 font-normal`}
                    onChange={(event) => change(index, { isOpen: event.target.value === 'open' })}>
                    <option value="choice">Múltipla escolha</option>
                    <option value="open">Resposta escrita</option>
                  </select>
                </label>
                <label className="font-semibold text-slate-700">
                  Pontos
                  <input type="number" min={1} max={1000} required value={question.points || ''} className={`${field} mt-1 font-normal`}
                    onChange={(event) => change(index, { points: Number(event.target.value) })} />
                </label>
              </div>
              {!question.isOpen && (
                <div className="space-y-2">
                  <p className="font-semibold text-slate-700">Alternativas (marque a correta)</p>
                  {question.options.map((option, optionIndex) => (
                    <div key={optionIndex} className="flex items-center gap-2">
                      <input type="radio" name={`correct-${question.id}`} checked={question.correct === optionIndex}
                        onChange={() => change(index, { correct: optionIndex })} className="accent-emerald-600"
                        aria-label={`Alternativa ${optionIndex + 1} é a correta`} />
                      <input value={option} required aria-label={`Alternativa ${optionIndex + 1}`} placeholder={`Alternativa ${optionIndex + 1}`}
                        onChange={(event) => change(index, {
                          options: question.options.map((item, i) => (i === optionIndex ? event.target.value : item)),
                        })}
                        className={field} />
                      {question.options.length > 2 && (
                        <button type="button" onClick={() => removeOption(index, optionIndex)}
                          aria-label={`Remover alternativa ${optionIndex + 1}`} className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                  {question.options.length < MAX_OPTIONS && (
                    <button type="button" onClick={() => change(index, { options: [...question.options, ''] })}
                      className="font-semibold text-blue-700 hover:underline">+ Alternativa</button>
                  )}
                </div>
              )}
            </fieldset>
          ))}

          <Button type="button" variant="outline" size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => setQuestions([...questions, newQuestion()])}>
            Adicionar pergunta
          </Button>

          <label className="flex items-center gap-2 font-semibold text-slate-800">
            <input type="checkbox" checked={isPublished} onChange={(event) => setIsPublished(event.target.checked)} />
            Publicar para os alunos
          </label>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button type="submit" isLoading={isSaving}>Salvar avaliação</Button>
          </div>
        </form>
      ) : <p className="py-8 text-center text-xs text-slate-500">Carregando avaliação...</p>}
    </Modal>
  );
};
