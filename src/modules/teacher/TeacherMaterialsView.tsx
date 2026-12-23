import React, { useEffect, useState } from 'react';
import { Download, FileText, MessageSquareText, Plus, UserRound } from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { isStudent } from '../../shared/roles';
import { useAuth } from '../auth/AuthContext';
import { StudentFeedback, StudentMaterial, TeacherStudentRelationship, User } from '../../shared/types';
import { Button } from '../../shared/design-system/Button';
import { Card } from '../../shared/design-system/Card';
import { Badge } from '../../shared/design-system/Badge';
import { Input } from '../../shared/design-system/Input';
import { Modal } from '../../shared/design-system/Modal';
import { useToast } from '../../shared/design-system/Toast';

type AssignedStudent = { user: User; relationship: TeacherStudentRelationship };

export const TeacherMaterialsView: React.FC = () => {
  const { currentUser, activeRole } = useAuth();
  const teacherId = currentUser?.uid || '';
  const [students, setStudents] = useState<AssignedStudent[]>([]);
  const [selectedStudent, setSelectedStudent] = useState<AssignedStudent | null>(null);
  const [materials, setMaterials] = useState<StudentMaterial[]>([]);
  const [feedback, setFeedback] = useState<StudentFeedback[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [loadingStudentData, setLoadingStudentData] = useState(false);
  const [isMaterialModalOpen, setIsMaterialModalOpen] = useState(false);
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [assetType, setAssetType] = useState<StudentMaterial['assetType']>('pdf');
  const [feedbackContent, setFeedbackContent] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { success, error } = useToast();

  useEffect(() => {
    let active = true;
    async function loadStudents() {
      if (!teacherId) {
        setStudents([]);
        setLoadingStudents(false);
        return;
      }

      try {
        setLoadingStudents(true);
        const relationshipQuery = activeRole === 'admin'
          ? query(collection(db, 'teacherStudentRelationships'), where('status', '==', 'active'))
          : query(
              collection(db, 'teacherStudentRelationships'),
              where('teacherId', '==', teacherId),
              where('status', '==', 'active')
            );
        const relationshipSnapshot = await getDocs(relationshipQuery);
        const relationships = relationshipSnapshot.docs.map(
          (relationship) => ({ id: relationship.id, ...relationship.data() } as TeacherStudentRelationship)
        );
        const uniqueRelationships = [...new Map(
          relationships.map((relationship) => [relationship.studentId, relationship])
        ).values()];
        const studentSnapshots = await Promise.all(
          uniqueRelationships.map((relationship) => getDoc(doc(db, 'users', relationship.studentId)))
        );
        if (!active) return;
        const assignedStudents = studentSnapshots.flatMap((snapshot) => {
          if (!snapshot.exists() || !isStudent(snapshot.data() as User)) return [];
          const relationship = uniqueRelationships.find((item) => item.studentId === snapshot.id);
          return relationship
            ? [{ user: { uid: snapshot.id, ...snapshot.data() } as User, relationship }]
            : [];
        }).sort((left, right) => left.user.name.localeCompare(right.user.name));
        setStudents(assignedStudents);
        setSelectedStudent((previous) =>
          assignedStudents.find((item) => item.user.uid === previous?.user.uid) || assignedStudents[0] || null
        );
      } catch (loadError) {
        console.error('Failed to load assigned students:', loadError);
        error('Não foi possível carregar os alunos vinculados', String(loadError));
      } finally {
        if (active) setLoadingStudents(false);
      }
    }

    void loadStudents();
    return () => { active = false; };
  }, [teacherId, activeRole, error]);

  useEffect(() => {
    let active = true;
    async function loadStudentArea() {
      if (!selectedStudent) {
        setMaterials([]);
        setFeedback([]);
        return;
      }

      try {
        setLoadingStudentData(true);
        const contentTeacherId = selectedStudent.relationship.teacherId;
        const [materialsSnapshot, feedbackSnapshot] = await Promise.all([
          getDocs(query(
            collection(db, 'studentMaterials'),
            where('teacherId', '==', contentTeacherId),
            where('studentId', '==', selectedStudent.user.uid)
          )),
          getDocs(query(
            collection(db, 'studentFeedback'),
            where('teacherId', '==', contentTeacherId),
            where('studentId', '==', selectedStudent.user.uid)
          )),
        ]);
        if (!active) return;
        setMaterials(materialsSnapshot.docs.map(
          (material) => ({ id: material.id, ...material.data() } as StudentMaterial)
        ).sort((left, right) => right.createdAt.localeCompare(left.createdAt)));
        setFeedback(feedbackSnapshot.docs.map(
          (item) => ({ id: item.id, ...item.data() } as StudentFeedback)
        ).sort((left, right) => right.createdAt.localeCompare(left.createdAt)));
      } catch (loadError) {
        console.error('Failed to load student materials and feedback:', loadError);
        error('Não foi possível carregar a área deste aluno', String(loadError));
      } finally {
        if (active) setLoadingStudentData(false);
      }
    }

    void loadStudentArea();
    return () => { active = false; };
  }, [selectedStudent?.user.uid, teacherId, error]);

  const handleAddMaterial = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedStudent || !teacherId) return;
    try {
      setIsSubmitting(true);
      const materialId = `student-material-${Date.now()}`;
      const contentTeacherId = selectedStudent.relationship.teacherId;
      const material: StudentMaterial = {
        id: materialId,
        studentId: selectedStudent.user.uid,
        teacherId: contentTeacherId,
        title: title.trim(),
        description: description.trim(),
        assetType,
        externalUrl: externalUrl.trim(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'studentMaterials', materialId), {
        ...material,
      });
      setMaterials((previous) => [material, ...previous]);
      setTitle('');
      setDescription('');
      setExternalUrl('');
      setIsMaterialModalOpen(false);
      success('Material adicionado à área do aluno.');
    } catch (saveError) {
      error('Não foi possível salvar o material', String(saveError));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAddFeedback = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedStudent || !teacherId || !feedbackContent.trim()) return;
    try {
      setIsSubmitting(true);
      const feedbackId = `student-feedback-${Date.now()}`;
      const contentTeacherId = selectedStudent.relationship.teacherId;
      const item: StudentFeedback = {
        id: feedbackId,
        studentId: selectedStudent.user.uid,
        teacherId: contentTeacherId,
        content: feedbackContent.trim(),
        createdAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'studentFeedback', feedbackId), {
        ...item,
      });
      setFeedback((previous) => [item, ...previous]);
      setFeedbackContent('');
      setIsFeedbackModalOpen(false);
      success('Feedback enviado para a área do aluno.');
    } catch (saveError) {
      error('Não foi possível salvar o feedback', String(saveError));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 text-left">
      <div>
        <h1 className="text-xl font-bold text-slate-900 tracking-tight">Área do Professor</h1>
        <p className="mt-1 text-xs text-slate-500">
          Escolha um aluno vinculado para compartilhar materiais e enviar feedback individual.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">Alunos vinculados</h2>
            <Badge variant="blue">{students.length}</Badge>
          </div>
          <div className="space-y-2">
            {students.map((student) => (
              <button
                key={student.user.uid}
                type="button"
                onClick={() => setSelectedStudent(student)}
                className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors ${
                  selectedStudent?.user.uid === student.user.uid
                    ? 'border-blue-500 bg-blue-50'
                    : 'border-slate-200 hover:border-blue-300 hover:bg-slate-50'
                }`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-700">
                  {(student.user.name || student.user.email).charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-slate-900">
                    {student.user.name || 'Aluno'}
                  </span>
                  <span className="block truncate text-[10px] text-slate-500">{student.user.email}</span>
                </span>
              </button>
            ))}
            {!students.length && (
              <p className="py-6 text-center text-xs text-slate-400">
                {loadingStudents ? 'Carregando alunos...' : 'Nenhum aluno com vínculo ativo.'}
              </p>
            )}
          </div>
        </Card>

        <div className="space-y-5">
          {selectedStudent ? (
            <>
              <Card>
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-3">
                    <UserRound className="h-5 w-5 text-blue-600" />
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">{selectedStudent.user.name || 'Aluno'}</h2>
                      <p className="text-[11px] text-slate-500">{selectedStudent.user.email}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => setIsFeedbackModalOpen(true)}
                      leftIcon={<MessageSquareText className="h-3.5 w-3.5" />}>
                      Enviar feedback
                    </Button>
                    <Button size="sm" onClick={() => setIsMaterialModalOpen(true)}
                      leftIcon={<Plus className="h-3.5 w-3.5" />}>
                      Adicionar material
                    </Button>
                  </div>
                </div>
              </Card>

              <section className="space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">Materiais deste aluno</h2>
                {materials.map((material) => (
                  <Card key={material.id}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <FileText className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
                        <div className="min-w-0">
                          <h3 className="text-xs font-semibold text-slate-900">{material.title}</h3>
                          <p className="mt-1 text-[11px] text-slate-500">{material.description || 'Sem descrição.'}</p>
                          <Badge variant="slate" size="sm" className="mt-2 uppercase">{material.assetType}</Badge>
                        </div>
                      </div>
                      <a href={material.externalUrl} target="_blank" rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-50 px-3 py-2 text-[11px] font-semibold text-blue-700 hover:bg-blue-100">
                        <Download className="h-3.5 w-3.5" /> Abrir
                      </a>
                    </div>
                  </Card>
                ))}
                {!materials.length && (
                  <p className="rounded-xl border border-dashed border-slate-300 py-8 text-center text-xs text-slate-400">
                    {loadingStudentData ? 'Carregando materiais...' : 'Nenhum material compartilhado ainda.'}
                  </p>
                )}
              </section>

              <section className="space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600">Feedbacks enviados</h2>
                {feedback.map((item) => (
                  <Card key={item.id}>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{item.content}</p>
                    <p className="mt-3 text-[10px] text-slate-400">
                      {new Date(item.createdAt).toLocaleString('pt-BR')}
                    </p>
                  </Card>
                ))}
                {!feedback.length && (
                  <p className="rounded-xl border border-dashed border-slate-300 py-8 text-center text-xs text-slate-400">
                    {loadingStudentData ? 'Carregando feedbacks...' : 'Nenhum feedback enviado ainda.'}
                  </p>
                )}
              </section>
            </>
          ) : (
            <Card className="py-12 text-center text-xs text-slate-400">
              Selecione um aluno para acessar a área individual.
            </Card>
          )}
        </div>
      </div>

      <Modal isOpen={isMaterialModalOpen} onClose={() => setIsMaterialModalOpen(false)}
        title="Adicionar material" description="O link ficará disponível somente na área deste aluno.">
        <form onSubmit={handleAddMaterial} className="space-y-4">
          <Input label="Título" value={title} onChange={(event) => setTitle(event.target.value)} required />
          <Input label="URL do arquivo ou material" type="url" value={externalUrl}
            onChange={(event) => setExternalUrl(event.target.value)} required />
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Tipo</label>
            <select value={assetType} onChange={(event) => setAssetType(event.target.value as StudentMaterial['assetType'])}
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs">
              <option value="pdf">PDF</option>
              <option value="doc">Documento</option>
              <option value="sheet">Planilha</option>
              <option value="audio">Áudio</option>
              <option value="video">Vídeo</option>
              <option value="link">Link</option>
              <option value="slides">Slides</option>
            </select>
          </div>
          <label className="block text-xs font-semibold text-slate-700">
            Descrição
            <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={3}
              className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs font-normal" />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setIsMaterialModalOpen(false)}>Cancelar</Button>
            <Button type="submit" isLoading={isSubmitting}>Compartilhar</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={isFeedbackModalOpen} onClose={() => setIsFeedbackModalOpen(false)}
        title="Enviar feedback" description={`O feedback será exibido na área de ${selectedStudent?.user.name || 'aluno'}.`}>
        <form onSubmit={handleAddFeedback} className="space-y-4">
          <label className="block text-xs font-semibold text-slate-700">
            Feedback
            <textarea value={feedbackContent} onChange={(event) => setFeedbackContent(event.target.value)}
              rows={6} required className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs font-normal" />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setIsFeedbackModalOpen(false)}>Cancelar</Button>
            <Button type="submit" isLoading={isSubmitting}>Enviar feedback</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
