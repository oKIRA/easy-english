import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Download,
  MessageCircleQuestion,
  FileSpreadsheet,
  Music,
  File,
  Search,
} from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { useAuth } from '../auth/AuthContext';
import { LearningAsset, StudentFeedback, StudentMaterial } from '../../shared/types';
import { Card } from '../../shared/design-system/Card';
import { Badge } from '../../shared/design-system/Badge';
import { Input } from '../../shared/design-system/Input';
import { useToast } from '../../shared/design-system/Toast';
import { StudentQuestions } from '../questions/StudentQuestions';

export const StudentMaterialsView: React.FC = () => {
  const { currentUser } = useAuth();
  const studentId = currentUser?.uid;

  const [materials, setMaterials] = useState<LearningAsset[]>([]);
  const [studentMaterials, setStudentMaterials] = useState<StudentMaterial[]>([]);
  const [feedback, setFeedback] = useState<StudentFeedback[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [teacherId, setTeacherId] = useState('');
  const [questionTitle, setQuestionTitle] = useState('');
  const questionInput = useRef<HTMLTextAreaElement>(null);
  const { error } = useToast();

  useEffect(() => {
    async function loadMaterials() {
      if (!studentId) {
        setMaterials([]);
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        // Find assigned teacher
        const relSnap = await getDocs(
          query(
            collection(db, 'teacherStudentRelationships'),
            where('studentId', '==', studentId),
            where('status', '==', 'active')
          )
        );

        const teacherId = relSnap.docs[0]?.data().teacherId as string | undefined;
        setTeacherId(teacherId || '');
        if (!teacherId) {
          setMaterials([]);
          setStudentMaterials([]);
          setFeedback([]);
          return;
        }

        const [materialsSnapshot, studentMaterialsSnapshot, feedbackSnapshot] = await Promise.all([
          getDocs(query(
            collection(db, 'learningAssets'),
            where('teacherId', '==', teacherId),
            where('status', '==', 'published')
          )),
          getDocs(query(
            collection(db, 'studentMaterials'),
            where('teacherId', '==', teacherId),
            where('studentId', '==', studentId)
          )),
          getDocs(query(collection(db, 'studentFeedback'), where('studentId', '==', studentId))),
        ]);
        setMaterials(materialsSnapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as LearningAsset))
          .filter((material) => !material.status || material.status === 'published'));
        setStudentMaterials(studentMaterialsSnapshot.docs.map(
          (d) => ({ id: d.id, ...d.data() } as StudentMaterial)
        ));
        setFeedback(feedbackSnapshot.docs.map(
          (d) => ({ id: d.id, ...d.data() } as StudentFeedback)
        ).sort((left, right) => right.createdAt.localeCompare(left.createdAt)));
      } catch (e) {
        console.error('Failed to load student materials and feedback:', e);
        error('Não foi possível carregar materiais e feedbacks', String(e));
      } finally {
        setLoading(false);
      }
    }
    loadMaterials();
  }, [studentId, error]);

  const filteredMaterials = materials.filter(
    (m) =>
      m.title.toLowerCase().includes(search.toLowerCase()) ||
      (m.description && m.description.toLowerCase().includes(search.toLowerCase()))
  );
  const filteredStudentMaterials = studentMaterials.filter(
    (material) => material.title.toLowerCase().includes(search.toLowerCase())
      || (material.description || '').toLowerCase().includes(search.toLowerCase())
  );

  const askAbout = (title: string) => {
    setQuestionTitle(title);
    questionInput.current?.scrollIntoView({ block: 'center' });
    questionInput.current?.focus({ preventScroll: true });
  };

  const getAssetIcon = (type: string) => {
    switch (type) {
      case 'pdf':
        return <FileText className="w-5 h-5 text-rose-600" />;
      case 'sheet':
        return <FileSpreadsheet className="w-5 h-5 text-emerald-600" />;
      case 'audio':
        return <Music className="w-5 h-5 text-purple-600" />;
      default:
        return <File className="w-5 h-5 text-blue-600" />;
    }
  };

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Materiais e perguntas</h1>
          <p className="text-xs text-slate-500 mt-1">
            Veja o conteúdo que seu professor compartilhou e tire suas dúvidas com ele.
          </p>
        </div>
        <div className="w-full sm:w-72">
          <Input
            placeholder="Buscar material didático..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search className="w-4 h-4 text-slate-400" />}
          />
        </div>
      </div>

      {feedback.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-900">Feedback do professor</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {feedback.map((item) => (
              <Card key={item.id}>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{item.content}</p>
                <p className="mt-3 text-[10px] text-slate-400">
                  {new Date(item.createdAt).toLocaleString('pt-BR')}
                </p>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* Materials Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredMaterials.length + filteredStudentMaterials.length > 0 ? (
          [...filteredMaterials, ...filteredStudentMaterials].map((m) => (
            <Card key={m.id} className="flex flex-col justify-between hoverable">
              <div>
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                    {getAssetIcon(m.assetType)}
                  </div>
                  <Badge variant="blue" size="sm" className="uppercase">
                    {m.assetType}
                  </Badge>
                </div>
                <h3 className="text-xs font-bold text-slate-900 line-clamp-1">{m.title}</h3>
                <p className="text-[11px] text-slate-500 line-clamp-2 mt-1 leading-relaxed">
                  {m.description || 'Sem descrição.'}
                </p>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs mt-4">
                <button type="button" onClick={() => askAbout(m.title)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 font-semibold text-slate-600 hover:bg-slate-100">
                  <MessageCircleQuestion className="w-3.5 h-3.5" /> Perguntar
                </button>
                <a
                  href={m.externalUrl || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold transition-colors"
                >
                  <Download className="w-3.5 h-3.5" /> Abrir Material
                </a>
              </div>
            </Card>
          ))
        ) : (
          <div className="col-span-full py-12 text-center text-slate-400 text-xs">
            {loading ? 'Carregando materiais...' : 'Nenhum material encontrado.'}
          </div>
        )}
      </div>

      {studentId && teacherId && (
        <StudentQuestions studentId={studentId} studentName={currentUser?.name || ''} teacherId={teacherId}
          title={questionTitle} onTitleChange={setQuestionTitle} inputRef={questionInput} />
      )}
    </div>
  );
};
