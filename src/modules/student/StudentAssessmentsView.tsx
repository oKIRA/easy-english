import React, { useState, useEffect } from 'react';
import {
  Award,
  CheckCircle2,
  HelpCircle,
  CheckCircle,
} from 'lucide-react';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { useAuth } from '../auth/AuthContext';
import { Assessment, AssessmentResult } from '../../shared/types';
import { Button } from '../../shared/design-system/Button';
import { Badge } from '../../shared/design-system/Badge';
import { Card } from '../../shared/design-system/Card';
import { Modal } from '../../shared/design-system/Modal';
import { useToast } from '../../shared/design-system/Toast';
import { errorText, submitQuiz } from '../../services/schedulingService';

export const StudentAssessmentsView: React.FC = () => {
  const { currentUser } = useAuth();
  const studentId = currentUser!.uid;

  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [results, setResults] = useState<AssessmentResult[]>([]);
  const [activeQuiz, setActiveQuiz] = useState<Assessment | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [completedResult, setCompletedResult] = useState<AssessmentResult | null>(null);
  const [loading, setLoading] = useState(true);

  const { success, error } = useToast();

  const loadData = async () => {
    try {
      setLoading(true);
      // Load available assessments
      if (!studentId) return;
      const profile = await getDoc(doc(db, 'users', studentId));
      const teacherId = profile.data()?.activeTeacherId;
      const aSnap = teacherId ? await getDocs(query(
        collection(db, 'assessments'),
        where('teacherId', '==', teacherId),
        where('status', '==', 'published')
      )) : null;
      const aList: Assessment[] = [];
      aSnap?.forEach((d) => aList.push({ id: d.id, ...d.data() } as Assessment));
      setAssessments(aList);

      // Load my results
      const rSnap = await getDocs(
        query(collection(db, 'assessmentResults'), where('studentId', '==', studentId))
      );
      const rList: AssessmentResult[] = [];
      rSnap.forEach((d) => rList.push({ id: d.id, ...d.data() } as AssessmentResult));
      setResults(rList);
    } catch (e) {
      console.error('Failed to load assessments:', e);
      error('Não foi possível carregar as atividades', errorText(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [studentId]);

  const startQuiz = (quiz: Assessment) => {
    setActiveQuiz(quiz);
    setSelectedAnswers({});
    setCompletedResult(null);
  };

  const handleSubmitQuiz = async () => {
    if (!activeQuiz) return;
    const questions = activeQuiz.questions || [];
    if (!questions.length || questions.some((question) => !selectedAnswers[question.id]?.trim())) {
      error('Responda todas as perguntas antes de enviar o quiz.');
      return;
    }

    try {
      setIsSubmitting(true);
      const result = await submitQuiz({ assessmentId: activeQuiz.id, answers: selectedAnswers });
      setResults((prev) => [result, ...prev.filter((r) => r.assessmentId !== activeQuiz.id)]);
      setCompletedResult(result);
      success('Respostas enviadas', result.status === 'graded' ? `Sua nota foi ${result.score} / ${result.maxScore}.` : 'Seu professor vai corrigir.');
    } catch (err) {
      error('Falha ao enviar respostas', errorText(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div>
        <h1 className="text-xl font-bold text-slate-900 tracking-tight">Atividades e notas</h1>
        <p className="text-xs text-slate-500 mt-1">
          Responda às atividades do seu professor e veja suas notas e comentários.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Available Tests to Take */}
        <div className="space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-blue-600" /> Para responder
          </h2>

          <div className="space-y-3">
            {!assessments.length && (
              <Card className="py-12 text-center text-xs text-slate-500">
                {loading ? 'Carregando atividades...' : 'Seu professor ainda não publicou atividades.'}
              </Card>
            )}
            {assessments.map((a) => {
              const alreadyTaken = results.find((r) => r.assessmentId === a.id);
              return (
                <Card key={a.id} className="hoverable">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1.5">
                        {alreadyTaken && (
                          <Badge variant={alreadyTaken.status === 'graded' ? 'emerald' : 'amber'} size="sm">
                            {alreadyTaken.status === 'graded' ? `Nota: ${alreadyTaken.score}` : 'Aguardando correção'}
                          </Badge>
                        )}
                      </div>
                      <h3 className="text-xs font-bold text-slate-900">{a.title}</h3>
                      <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">{a.description}</p>
                    </div>

                    <div className="text-right shrink-0">
                      <Button
                        size="sm"
                        variant={alreadyTaken ? 'outline' : 'primary'}
                        onClick={() => startQuiz(a)}
                      >
                        {alreadyTaken ? 'Refazer Teste' : 'Iniciar Teste'}
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>

        {/* History of Grades & Feedback */}
        <div className="space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2">
            <Award className="w-4 h-4 text-purple-600" /> Minhas notas
          </h2>

          <div className="space-y-3">
            {results.length > 0 ? (
              results.map((r) => (
                <Card key={r.id} className="border-l-4 border-l-purple-600">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-slate-900">
                      {assessments.find((assessment) => assessment.id === r.assessmentId)?.title || 'Quiz'}
                    </span>
                    <Badge variant={r.status === 'graded' && r.score >= (r.maxScore ?? 100) * 0.7 ? 'emerald' : 'amber'} size="sm">
                      {r.status === 'graded' ? `Nota: ${r.score} / ${r.maxScore ?? 100}` : 'Aguardando correção'}
                    </Badge>
                  </div>

                  {r.feedback && <div className="p-3 bg-purple-50/50 rounded-xl border border-purple-100 text-xs">
                    <span className="font-semibold text-purple-900 block mb-1">
                      Comentário do professor:
                    </span>
                    <p className="whitespace-pre-wrap break-words text-slate-700">{r.feedback}</p>
                  </div>}

                  {r.gradedAt && (
                    <p className="pt-2 text-[10px] text-slate-500">
                      {r.gradedBy ? 'Corrigido pelo professor' : 'Corrigido automaticamente'} em {new Date(r.gradedAt).toLocaleDateString('pt-BR')}
                    </p>
                  )}
                </Card>
              ))
            ) : (
              <Card className="text-center py-12 text-slate-400 text-xs">
                Você ainda não concluiu avaliações. Selecione um teste ao lado.
              </Card>
            )}
          </div>
        </div>
      </div>

      {/* Modal: Interactive Quiz Taker */}
      <Modal
        isOpen={Boolean(activeQuiz)}
        onClose={() => setActiveQuiz(null)}
        title={activeQuiz?.title || 'Avaliação de Inglês'}
        description={activeQuiz?.description || 'Responda todas as perguntas antes de enviar.'}
        maxWidth="2xl"
      >
        {activeQuiz && (
          <div className="space-y-6 text-xs">
            {completedResult ? (
              <div className="p-6 text-center space-y-3 bg-emerald-50 rounded-2xl border border-emerald-200">
                <CheckCircle className="w-12 h-12 text-emerald-600 mx-auto" />
                <h3 className="text-lg font-bold text-emerald-900">Respostas enviadas!</h3>
                {completedResult.status !== 'graded' ? (
                  <p className="text-xs text-emerald-800">Seu professor vai corrigir e a nota aparece aqui.</p>
                ) : <p className="text-xs text-emerald-700">
                  Sua pontuação final:{' '}
                  <strong className="text-base font-bold">
                    {completedResult.score} / {completedResult.maxScore} pontos
                  </strong>
                </p>}
                <Button size="sm" onClick={() => setActiveQuiz(null)}>
                  Fechar Avaliação
                </Button>
              </div>
            ) : (
              <>
                <div className="space-y-6">
                  {(activeQuiz.questions || []).map((q, qIndex) => (
                    <div key={q.id} className="p-4 rounded-xl border border-slate-200 bg-white space-y-3 shadow-2xs">
                      <p className="font-bold text-slate-900 text-xs">
                        Pergunta {qIndex + 1}: {q.prompt}
                      </p>
                      {q.type === 'open_text' ? (
                        <textarea rows={4} maxLength={5000} aria-label={`Resposta da pergunta ${qIndex + 1}`} value={selectedAnswers[q.id] || ''}
                          onChange={(event) => setSelectedAnswers({ ...selectedAnswers, [q.id]: event.target.value })}
                          placeholder="Escreva sua resposta" className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900" />
                      ) : <div className="space-y-2">
                        {(q.options || []).map((opt) => {
                          const isSelected = selectedAnswers[q.id] === opt;
                          return (
                            <label
                              key={opt}
                              onClick={() => setSelectedAnswers({ ...selectedAnswers, [q.id]: opt })}
                              className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                                isSelected
                                  ? 'border-blue-600 bg-blue-50/60 font-semibold text-blue-900'
                                  : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                              }`}
                            >
                              <input
                                type="radio"
                                name={q.id}
                                checked={isSelected}
                                onChange={() => {}}
                                className="accent-blue-600"
                              />
                              <span className="text-xs leading-relaxed">{opt}</span>
                            </label>
                          );
                        })}
                      </div>}
                    </div>
                  ))}
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <Button variant="ghost" onClick={() => setActiveQuiz(null)}>
                    Cancelar
                  </Button>
                  <Button
                    onClick={handleSubmitQuiz}
                    isLoading={isSubmitting}
                    disabled={(activeQuiz.questions || []).some((question) => !selectedAnswers[question.id]?.trim())}
                  >
                    Enviar respostas
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
