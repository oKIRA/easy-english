import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  Edit2,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  collection,
  getDoc,
  getDocs,
  doc,
  setDoc,
  updateDoc,
  query,
  where,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { useAuth } from '../auth/AuthContext';
import { Assessment, AssessmentResult } from '../../shared/types';
import { Button } from '../../shared/design-system/Button';
import { Badge } from '../../shared/design-system/Badge';
import { Card } from '../../shared/design-system/Card';
import { Modal } from '../../shared/design-system/Modal';
import { ActionMenu } from '../../shared/design-system/ActionMenu';
import { Tabs } from '../../shared/design-system/Tabs';
import { useToast } from '../../shared/design-system/Toast';
import { AssessmentEditor } from './AssessmentEditor';
import { ConfirmDelete, DeleteTarget } from './ConfirmDelete';
import { TeacherDashboards } from '../dashboard/TeacherDashboards';

export const TeacherAssessmentsView: React.FC = () => {
  const { currentUser } = useAuth();
  const teacherId = currentUser!.uid;

  const [activeTab, setActiveTab] = useState<'dashboard' | 'assessments' | 'submissions'>('dashboard');
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [results, setResults] = useState<AssessmentResult[]>([]);
  const [studentNames, setStudentNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  const [editing, setEditing] = useState<Assessment | 'new' | null>(null);
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);

  // Grade Modal
  const [selectedResult, setSelectedResult] = useState<AssessmentResult | null>(null);
  const [gradeScore, setGradeScore] = useState(0);
  const [gradeFeedback, setGradeFeedback] = useState('');
  const [answerKey, setAnswerKey] = useState<Record<string, string>>({});
  const [isGrading, setIsGrading] = useState(false);

  const { success, error } = useToast();

  const loadAssessmentsData = async () => {
    try {
      setLoading(true);
      // Load assessments
      const aSnap = await getDocs(
        query(collection(db, 'assessments'), where('teacherId', '==', teacherId))
      );
      const aList: Assessment[] = [];
      aSnap.forEach((d) => aList.push({ id: d.id, ...d.data() } as Assessment));
      setAssessments(aList);

      // Load results
      const rSnap = await getDocs(
        query(collection(db, 'assessmentResults'), where('teacherId', '==', teacherId))
      );
      const rList: AssessmentResult[] = [];
      rSnap.forEach((d) => rList.push({ id: d.id, ...d.data() } as AssessmentResult));
      setResults(rList);
      const relSnap = await getDocs(query(
        collection(db, 'teacherStudentRelationships'),
        where('teacherId', '==', teacherId),
        where('status', '==', 'active')
      ));
      const activeStudentIds = new Set(relSnap.docs.map((relationship) => relationship.data().studentId));
      const assignedStudentIds = [...new Set(rList.map((result) => result.studentId))]
        .filter((studentId) => activeStudentIds.has(studentId));
      const studentSnapshots = await Promise.all(
        assignedStudentIds.map((studentId) => getDoc(doc(db, 'users', studentId)))
      );
      const names: Record<string, string> = {};
      studentSnapshots.forEach((student) => {
        if (student.exists()) names[student.id] = String(student.data().name || '');
      });
      setStudentNames(names);
    } catch (e) {
      console.error('Failed to load assessments:', e);
      error('Não foi possível carregar avaliações e envios', String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAssessmentsData();
  }, [teacherId]);

  const handleSaveGrade = async () => {
    if (!selectedResult) return;
    const maxScore = selectedResult.maxScore ?? 100;
    const score = Math.min(maxScore, Math.max(0, Number(gradeScore)));
    try {
      setIsGrading(true);
      await updateDoc(doc(db, 'assessmentResults', selectedResult.id), {
        score,
        feedback: gradeFeedback,
        status: 'graded',
        gradedBy: teacherId,
        gradedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      });

      // Audit Log
      await setDoc(doc(db, 'auditLogs', `log-${Date.now()}`), {
        actorId: teacherId,
        actorName: currentUser?.name || 'Professor',
        action: 'GRADE_ASSESSMENT_RESULT',
        entityType: 'assessmentResults',
        entityId: selectedResult.id,
        targetUserId: selectedResult.studentId,
        metadata: { score, maxScore, feedback: gradeFeedback },
        createdAt: new Date().toISOString(),
      });

      setResults((prev) =>
        prev.map((r) =>
          r.id === selectedResult.id
            ? { ...r, score, maxScore, feedback: gradeFeedback, status: 'graded' }
            : r
        )
      );

      setSelectedResult(null);
      success('Avaliação corrigida!', 'O aluno já vê a nota e o feedback.');
    } catch (err) {
      error('Erro ao registrar nota', String(err));
    } finally {
      setIsGrading(false);
    }
  };

  const openGradeModal = (res: AssessmentResult) => {
    setSelectedResult(res);
    setGradeScore(res.score ?? 0);
    setGradeFeedback(res.feedback || '');
    setAnswerKey({});
    getDoc(doc(db, 'assessmentKeys', res.assessmentId))
      .then((key) => setAnswerKey(key.data()?.answers || {}))
      .catch((keyError) => console.error('Failed to load answer key:', keyError));
  };

  const toggleStatus = async (assessment: Assessment) => {
    const status = assessment.status === 'published' ? 'draft' : 'published';
    try {
      await updateDoc(doc(db, 'assessments', assessment.id), { status, updatedAt: serverTimestamp() });
      setAssessments((prev) => prev.map((a) => (a.id === assessment.id ? { ...a, status } : a)));
      success(status === 'published' ? 'Avaliação publicada' : 'Avaliação em rascunho');
    } catch (statusError) {
      error('Não foi possível alterar a avaliação', String(statusError));
    }
  };

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Dashboard dos alunos</h1>
          <p className="text-xs text-slate-500 mt-1">
            Monte o dashboard de cada aluno, crie avaliações e corrija as respostas.
          </p>
        </div>
      </div>

      <Tabs
        activeTab={activeTab}
        onChange={(tabId) => setActiveTab(tabId as any)}
        tabs={[
          { id: 'dashboard', label: 'Dashboard do aluno' },
          { id: 'submissions', label: 'Envios de Alunos & Correções', badge: results.length },
          { id: 'assessments', label: 'Avaliações Criadas', badge: assessments.length },
        ]}
      />

      {activeTab === 'dashboard' && <TeacherDashboards />}

      {/* Tab 1: Submissions */}
      {activeTab === 'submissions' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 font-semibold text-slate-700">
              <tr>
                <th className="px-4 py-3">Aluno</th>
                <th className="px-4 py-3">Avaliação</th>
                <th className="px-4 py-3">Nota Atual</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Feedback Pedagógico</th>
                <th className="px-4 py-3 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {results.length > 0 ? (
                results.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <UserCheck className="w-4 h-4 text-blue-600" />
                        <span className="font-semibold text-slate-900">{studentNames[r.studentId] || 'Aluno'}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-slate-600">
                      {assessments.find((assessment) => assessment.id === r.assessmentId)?.title || 'Avaliação'}
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="text-sm font-bold text-slate-900">{r.score}</span>
                      <span className="text-slate-400 text-[10px]"> / {r.maxScore ?? 100}</span>
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge variant={r.status === 'graded' ? 'emerald' : 'amber'}>
                        {r.status === 'graded' ? 'Corrigido' : 'Pendente de Nota'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3.5 text-slate-500 max-w-xs truncate italic">
                      {r.feedback || 'Sem feedback atribuído'}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openGradeModal(r)}
                        leftIcon={<Edit2 className="w-3.5 h-3.5 text-blue-600" />}
                      >
                        {r.status === 'graded' ? 'Editar Nota' : 'Avaliar'}
                      </Button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    {loading ? 'Carregando envios...' : 'Nenhum envio de aluno no momento.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 2: Assessments created */}
      {activeTab === 'assessments' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setEditing('new')} leftIcon={<Plus className="w-3.5 h-3.5" />}>Nova avaliação</Button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {assessments.map((a) => {
              const isPublished = a.status === 'published';
              return (
                <Card key={a.id} className="flex flex-col justify-between">
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <Badge variant={isPublished ? 'emerald' : 'amber'} size="sm">{isPublished ? 'Publicada' : 'Rascunho'}</Badge>
                      <ActionMenu label={`Opções de ${a.title}`} className="text-slate-500" actions={[
                        { label: 'Editar', icon: Edit2, onClick: () => setEditing(a) },
                        { label: isPublished ? 'Voltar para rascunho' : 'Publicar', icon: isPublished ? EyeOff : Eye, onClick: () => void toggleStatus(a) },
                        { label: 'Excluir', icon: Trash2, danger: true, onClick: () => setDeleting({
                          collection: 'assessments', id: a.id, name: a.title,
                          consequence: 'As respostas e notas dos alunos nesta avaliação também serão apagadas.',
                        }) },
                      ]} />
                    </div>
                    <h3 className="text-sm font-bold text-slate-900">{a.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">{a.description}</p>
                  </div>
                  <p className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
                    {a.questions?.length || 0} pergunta(s) · {a.maxScore} pontos · {results.filter((r) => r.assessmentId === a.id).length} envio(s)
                  </p>
                </Card>
              );
            })}
          </div>
          {!assessments.length && (
            <p className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-xs text-slate-500">
              {loading ? 'Carregando avaliações...' : 'Nenhuma avaliação criada ainda.'}
            </p>
          )}
        </div>
      )}

      {editing && (
        <AssessmentEditor key={editing === 'new' ? 'new' : editing.id} teacherId={teacherId}
          assessment={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onSaved={(saved) => setAssessments((prev) => [saved, ...prev.filter((a) => a.id !== saved.id)])} />
      )}
      <ConfirmDelete target={deleting} onClose={() => setDeleting(null)} onDeleted={({ id }) => {
        setAssessments((prev) => prev.filter((a) => a.id !== id));
        setResults((prev) => prev.filter((r) => r.assessmentId !== id));
      }} />

      {/* Modal: Grade Submission */}
      <Modal
        isOpen={Boolean(selectedResult)}
        onClose={() => setSelectedResult(null)}
        title="Atribuir Nota & Feedback Pedagógico"
        maxWidth="2xl"
      >
        <div className="space-y-4 text-xs">
          {(assessments.find((a) => a.id === selectedResult?.assessmentId)?.questions || []).map((question, index) => {
            const given = selectedResult?.answers?.[question.id];
            const correct = answerKey[question.id];
            return (
              <div key={question.id} className="rounded-xl border border-slate-200 p-3">
                <p className="font-semibold text-slate-900">{index + 1}. {question.prompt} <span className="font-normal text-slate-500">({question.points} pontos)</span></p>
                <p className="mt-1.5 whitespace-pre-wrap break-words text-slate-700">{given || 'Sem resposta'}</p>
                {correct && (
                  <p className={`mt-1.5 font-semibold ${given === correct ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {given === correct ? 'Correta' : `Errada. Resposta certa: ${correct}`}
                  </p>
                )}
              </div>
            );
          })}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nota Final (0 a {selectedResult?.maxScore ?? 100})
            </label>
            <input
              type="number"
              min={0}
              max={selectedResult?.maxScore ?? 100}
              value={gradeScore}
              onChange={(e) => setGradeScore(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 p-2 text-sm font-bold text-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Feedback Construtivo & Devolutiva ao Aluno
            </label>
            <textarea
              rows={4}
              value={gradeFeedback}
              onChange={(e) => setGradeFeedback(e.target.value)}
              placeholder="Aponte os acertos, expressões bem empregadas e recomendações de estudo para as próximas sessões..."
              className="w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setSelectedResult(null)}>
              Cancelar
            </Button>
            <Button onClick={handleSaveGrade} isLoading={isGrading} leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}>
              Registrar Nota
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
