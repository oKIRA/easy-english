import React, { useState, useEffect } from 'react';
import {
  Award,
  CheckCircle2,
  Clock,
  Edit2,
  FileCheck,
  UserCheck,
  HelpCircle,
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
import { Card, CardHeader } from '../../shared/design-system/Card';
import { Modal } from '../../shared/design-system/Modal';
import { Input } from '../../shared/design-system/Input';
import { Tabs } from '../../shared/design-system/Tabs';
import { useToast } from '../../shared/design-system/Toast';
import { TeacherDashboards } from '../dashboard/TeacherDashboards';

export const TeacherAssessmentsView: React.FC = () => {
  const { currentUser } = useAuth();
  const teacherId = currentUser!.uid;

  const [activeTab, setActiveTab] = useState<'dashboard' | 'assessments' | 'submissions'>('dashboard');
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [results, setResults] = useState<AssessmentResult[]>([]);
  const [studentNames, setStudentNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  // Grade Modal
  const [selectedResult, setSelectedResult] = useState<AssessmentResult | null>(null);
  const [gradeScore, setGradeScore] = useState(90);
  const [gradeFeedback, setGradeFeedback] = useState('');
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

      // Send student notification
      await setDoc(doc(db, 'notifications', `notif-${Date.now()}`), {
        userId: selectedResult.studentId,
        type: 'new_grade',
        title: 'Nova Nota Disponível',
        message: `Sua avaliação foi corrigida pelo Prof. ${currentUser?.name || 'Docente'}. Nota: ${score}/${maxScore}.`,
        relatedEntityId: selectedResult.id,
        readAt: null,
        createdAt: new Date().toISOString(),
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
      success('Avaliação corrigida!', 'Nota e feedback registrados com notificação enviada ao estudante.');
    } catch (err) {
      error('Erro ao registrar nota', String(err));
    } finally {
      setIsGrading(false);
    }
  };

  const openGradeModal = (res: AssessmentResult) => {
    setSelectedResult(res);
    setGradeScore(res.score ?? Math.min(85, res.maxScore ?? 100));
    setGradeFeedback(res.feedback || '');
  };

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Dashboard dos alunos</h1>
          <p className="text-xs text-slate-500 mt-1">
            Monte o dashboard de cada aluno e acompanhe o que ele já fez.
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
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {assessments.map((a) => (
            <Card key={a.id} className="flex flex-col justify-between hoverable">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <Badge variant="blue" className="uppercase" size="sm">
                    {a.assessmentType}
                  </Badge>
                  <span className="text-[10px] text-slate-400 font-semibold">
                    Pontos Máx: {a.maxScore}
                  </span>
                </div>
                <h3 className="text-xs font-bold text-slate-900">{a.title}</h3>
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">{a.description}</p>
                <div className="mt-3 text-[10px] text-slate-400 flex items-center gap-1">
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>{a.questions?.length || 0} questões interativas</span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs mt-4">
                <span className="text-[10px] text-emerald-600 font-semibold">Publicado</span>
                <Badge variant="slate" size="sm">
                  Ativo
                </Badge>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Modal: Grade Submission */}
      <Modal
        isOpen={Boolean(selectedResult)}
        onClose={() => setSelectedResult(null)}
        title="Atribuir Nota & Feedback Pedagógico"
        description="Preserva o histórico de alterações para a integridade acadêmica."
      >
        <div className="space-y-4 text-xs">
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
