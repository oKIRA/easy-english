import React, { useState, useEffect } from 'react';
import {
  BookOpen,
  Plus,
  Video,
  FileText,
  Clock,
  Layers,
  Eye,
  EyeOff,
  Pencil,
  Trash2,
} from 'lucide-react';
import {
  collection,
  getDocs,
  doc,
  setDoc,
  updateDoc,
  query,
  where,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { errorText } from '../../services/schedulingService';
import { fileExtension, uploadFile } from '../../services/storageService';
import { useAuth } from '../auth/AuthContext';
import { Course, CourseModule, Lesson, MediaAsset } from '../../shared/types';
import { Button } from '../../shared/design-system/Button';
import { Badge } from '../../shared/design-system/Badge';
import { ActionMenu } from '../../shared/design-system/ActionMenu';
import { Card } from '../../shared/design-system/Card';
import { Modal } from '../../shared/design-system/Modal';
import { Input } from '../../shared/design-system/Input';
import { useToast } from '../../shared/design-system/Toast';
import { WordEditor } from '../../shared/design-system/WordEditor';
import { ConfirmDelete, DeleteTarget } from './ConfirmDelete';

const LEVELS = ['A1 - A2 Elementary', 'B1 - B2 Intermediate', 'C1 - C2 Advanced / Mastery', 'Business & Executive'];
// Depois de excluir um item, contar a lista repetiria um número já usado.
const nextOrder = (items: { order: number }[]) => Math.max(0, ...items.map((item) => item.order)) + 1;

export const TeacherCoursesView: React.FC = () => {
  const { currentUser } = useAuth();
  const teacherId = currentUser?.uid || '';

  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [modules, setModules] = useState<CourseModule[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [loading, setLoading] = useState(true);

  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [editingModule, setEditingModule] = useState<CourseModule | null>(null);
  const [editingLesson, setEditingLesson] = useState<Lesson | null>(null);

  // Modal: New Course
  const [isCourseModalOpen, setIsCourseModalOpen] = useState(false);
  const [courseTitle, setCourseTitle] = useState('');
  const [courseDesc, setCourseDesc] = useState('');
  const [courseCoverImageUrl, setCourseCoverImageUrl] = useState('');
  const [courseCoverFile, setCourseCoverFile] = useState<File | null>(null);
  const [courseLevel, setCourseLevel] = useState(LEVELS[1]);

  // Modal: New Module
  const [isModuleModalOpen, setIsModuleModalOpen] = useState(false);
  const [moduleTitle, setModuleTitle] = useState('');
  const [moduleDesc, setModuleDesc] = useState('');

  // Modal: New Lesson
  const [isLessonModalOpen, setIsLessonModalOpen] = useState(false);
  const [targetModuleId, setTargetModuleId] = useState('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonContentType, setLessonContentType] = useState<'video' | 'text'>('video');
  const [lessonDuration, setLessonDuration] = useState(25);
  const [lessonVideoUrl, setLessonVideoUrl] = useState('');
  const [lessonText, setLessonText] = useState('');
  const [videoLibrary, setVideoLibrary] = useState<MediaAsset[]>([]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const { success, error } = useToast();

  const loadCourses = async () => {
    if (!teacherId) return;
    try {
      setLoading(true);
      const snap = await getDocs(
        query(collection(db, 'courses'), where('teacherId', '==', teacherId))
      );
      const list: Course[] = [];
      snap.forEach((d) => list.push({ id: d.id, ...d.data() } as Course));
      setCourses(list);

      if (list.length > 0 && !selectedCourse) {
        selectCourse(list[0]);
      }
    } catch (e) {
      console.error('Failed to load teacher courses:', e);
      error('Não foi possível carregar seus cursos', String(e));
    } finally {
      setLoading(false);
    }
  };

  const selectCourse = async (course: Course) => {
    setSelectedCourse(course);
    try {
      // Load modules
      const mSnap = await getDocs(
        query(collection(db, 'modules'), where('courseId', '==', course.id))
      );
      const mList: CourseModule[] = [];
      mSnap.forEach((d) => mList.push({ id: d.id, ...d.data() } as CourseModule));
      mList.sort((a, b) => a.order - b.order);
      setModules(mList);

      // Load lessons
      const lSnap = await getDocs(
        query(collection(db, 'lessons'), where('courseId', '==', course.id))
      );
      const lList: Lesson[] = [];
      lSnap.forEach((d) => lList.push({ id: d.id, ...d.data() } as Lesson));
      lList.sort((a, b) => a.order - b.order);
      setLessons(lList);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    loadCourses();
  }, [teacherId]);

  useEffect(() => {
    if (!isLessonModalOpen || !teacherId) return;
    getDocs(query(collection(db, 'mediaAssets'), where('teacherId', '==', teacherId)))
      .then((snap) => setVideoLibrary(snap.docs.map((d) => ({ ...d.data(), id: d.id } as MediaAsset)).filter((m) => m.downloadUrl)))
      .catch((e) => console.error('Failed to load video library:', e));
  }, [isLessonModalOpen, teacherId]);

  const openCourse = (course?: Course) => {
    setEditingCourse(course || null);
    setCourseTitle(course?.title || '');
    setCourseDesc(course?.description || '');
    setCourseCoverImageUrl(course?.coverImageUrl || '');
    setCourseCoverFile(null);
    setCourseLevel(course?.level || LEVELS[1]);
    setIsCourseModalOpen(true);
  };

  const openModule = (module?: CourseModule) => {
    setEditingModule(module || null);
    setModuleTitle(module?.title || '');
    setModuleDesc(module?.description || '');
    setIsModuleModalOpen(true);
  };

  const openLesson = (moduleId: string, lesson?: Lesson) => {
    setTargetModuleId(moduleId);
    setEditingLesson(lesson || null);
    setLessonTitle(lesson?.title || '');
    setLessonContentType(lesson?.contentType === 'text' ? 'text' : 'video');
    setLessonDuration(lesson?.estimatedDuration || 25);
    setLessonVideoUrl(lesson?.videoUrl || '');
    setLessonText(lesson?.contentText || '');
    setIsLessonModalOpen(true);
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teacherId) {
      error('Não foi possível identificar o professor autenticado.');
      return;
    }
    if (courseCoverFile && (
      !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(courseCoverFile.type)
      || courseCoverFile.size > 5 * 1024 * 1024
    )) {
      error('Imagem inválida', 'Escolha um arquivo de imagem com até 5 MB.');
      return;
    }

    let uploadedCover: Awaited<ReturnType<typeof uploadFile>> | null = null;
    let courseSaved = false;
    try {
      setIsSubmitting(true);
      const courseId = editingCourse?.id || `course-${Date.now()}`;
      let coverImageUrl = courseCoverImageUrl.trim() || null;
      if (courseCoverFile) {
        // Nome novo a cada envio: se salvar falhar, a capa em uso continua lá.
        uploadedCover = await uploadFile(
          `course-covers/${teacherId}/${courseId}.${Date.now()}${fileExtension(courseCoverFile.name)}`, courseCoverFile);
        coverImageUrl = uploadedCover.url;
      }
      const fields = { title: courseTitle, description: courseDesc, level: courseLevel, coverImageUrl };

      if (editingCourse) {
        await updateDoc(doc(db, 'courses', courseId), { ...fields, updatedAt: serverTimestamp() });
        courseSaved = true;
        setCourses((prev) => prev.map((c) => (c.id === courseId ? { ...c, ...fields } : c)));
        setSelectedCourse((current) => (current?.id === courseId ? { ...current, ...fields } : current));
        setIsCourseModalOpen(false);
        success('Curso atualizado');
        return;
      }

      const newCourse: Course = {
        id: courseId,
        ...fields,
        teacherId,
        status: 'published',
        visibility: 'all_my_students',
        modulesCount: 0,
        lessonsCount: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await setDoc(doc(db, 'courses', courseId), {
        ...newCourse,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      courseSaved = true;

      // Audit Log
      await setDoc(doc(db, 'auditLogs', `log-${Date.now()}`), {
        actorId: teacherId,
        actorName: currentUser?.name || 'Professor',
        action: 'CREATE_COURSE',
        entityType: 'courses',
        entityId: courseId,
        metadata: { title: courseTitle },
        createdAt: new Date().toISOString(),
      });

      setCourses((prev) => [newCourse, ...prev]);
      setIsCourseModalOpen(false);
      selectCourse(newCourse);
      success('Curso criado com sucesso!', 'Agora você pode adicionar módulos e lições.');
    } catch (err) {
      if (!courseSaved) await uploadedCover?.remove();
      error('Não foi possível salvar o curso', errorText(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourse) return;
    try {
      setIsSubmitting(true);
      const fields = { title: moduleTitle, description: moduleDesc };
      if (editingModule) {
        await updateDoc(doc(db, 'modules', editingModule.id), { ...fields, updatedAt: serverTimestamp() });
        setModules((prev) => prev.map((m) => (m.id === editingModule.id ? { ...m, ...fields } : m)));
      } else {
        const newMod: CourseModule = {
          id: `mod-${Date.now()}`,
          courseId: selectedCourse.id,
          ...fields,
          order: nextOrder(modules),
          status: 'published',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        await setDoc(doc(db, 'modules', newMod.id), {
          ...newMod,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setModules((prev) => [...prev, newMod]);
      }
      setIsModuleModalOpen(false);
      success(editingModule ? 'Módulo atualizado' : 'Módulo adicionado!');
    } catch (err) {
      error('Não foi possível salvar o módulo', errorText(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourse || !targetModuleId) return;
    try {
      setIsSubmitting(true);
      const fields = {
        title: lessonTitle,
        contentType: lessonContentType,
        estimatedDuration: Number(lessonDuration),
        videoUrl: lessonContentType === 'video' ? lessonVideoUrl.trim() : '',
        contentText: lessonText,
      };
      if (editingLesson) {
        await updateDoc(doc(db, 'lessons', editingLesson.id), { ...fields, updatedAt: serverTimestamp() });
        setLessons((prev) => prev.map((l) => (l.id === editingLesson.id ? { ...l, ...fields } : l)));
      } else {
        const newLesson: Lesson = {
          id: `lesson-${Date.now()}`,
          courseId: selectedCourse.id,
          moduleId: targetModuleId,
          teacherId,
          description: '',
          ...fields,
          order: nextOrder(lessons),
          status: 'published',
          visibility: 'all_my_students',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        await setDoc(doc(db, 'lessons', newLesson.id), {
          ...newLesson,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setLessons((prev) => [...prev, newLesson]);
      }
      setIsLessonModalOpen(false);
      success(editingLesson ? 'Aula atualizada' : 'Aula publicada!');
    } catch (err) {
      error('Não foi possível salvar a aula', errorText(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleLessonStatus = async (lesson: Lesson) => {
    const status = lesson.status === 'published' ? 'draft' : 'published';
    try {
      await updateDoc(doc(db, 'lessons', lesson.id), { status, updatedAt: serverTimestamp() });
      setLessons((prev) => prev.map((l) => (l.id === lesson.id ? { ...l, status } : l)));
      success(status === 'published' ? 'Aula visível para os alunos' : 'Aula escondida dos alunos');
    } catch (err) {
      error('Não foi possível alterar a aula', errorText(err));
    }
  };

  const handleDeleted = ({ collection: kind, id }: DeleteTarget) => {
    if (kind === 'lessons') setLessons((prev) => prev.filter((l) => l.id !== id));
    if (kind === 'modules') {
      setModules((prev) => prev.filter((m) => m.id !== id));
      setLessons((prev) => prev.filter((l) => l.moduleId !== id));
    }
    if (kind === 'courses') {
      const rest = courses.filter((c) => c.id !== id);
      setCourses(rest);
      setModules([]);
      setLessons([]);
      if (rest[0]) void selectCourse(rest[0]);
      else setSelectedCourse(null);
    }
  };

  const toggleCourseStatus = async (course: Course) => {
    const nextStatus = course.status === 'published' ? 'draft' : 'published';
    try {
      await updateDoc(doc(db, 'courses', course.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      setCourses((prev) =>
        prev.map((c) => (c.id === course.id ? { ...c, status: nextStatus } : c))
      );
      if (selectedCourse?.id === course.id) {
        setSelectedCourse({ ...selectedCourse, status: nextStatus });
      }
      success(`Curso alterado para ${nextStatus === 'published' ? 'Publicado' : 'Rascunho'}`);
    } catch (err) {
      error('Erro ao alternar status do curso');
    }
  };

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Estúdio de Cursos & Aulas</h1>
          <p className="text-xs text-slate-500 mt-1">
            Organize trilhas pedagógicas, módulos temáticos e videoaulas para seus alunos vinculados.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => openCourse()}
          leftIcon={<Plus className="w-3.5 h-3.5" />}
        >
          Criar Novo Curso
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Course Selector List */}
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Meus Cursos Cadastrados ({courses.length})
          </h2>
          {courses.map((c) => {
            const isSelected = selectedCourse?.id === c.id;
            return (
              <div
                key={c.id}
                onClick={() => selectCourse(c)}
                className={`p-4 rounded-xl border cursor-pointer transition-all ${
                  isSelected
                    ? 'border-blue-500 bg-blue-50/50 shadow-xs ring-1 ring-blue-500'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                {c.coverImageUrl ? (
                  <img src={c.coverImageUrl} alt="" className="mb-3 h-28 w-full rounded-lg object-cover" />
                ) : (
                  <div className="mb-3 flex h-28 items-center justify-center rounded-lg bg-gradient-to-br from-blue-100 to-indigo-100">
                    <BookOpen className="h-8 w-8 text-blue-500" />
                  </div>
                )}
                <div className="flex items-center justify-between mb-1.5">
                  <Badge variant={c.status === 'published' ? 'emerald' : 'amber'} size="sm">
                    {c.status === 'published' ? 'Publicado' : 'Rascunho'}
                  </Badge>
                  <span className="text-[10px] text-slate-400 font-semibold">{c.level}</span>
                </div>
                <h3 className="text-xs font-bold text-slate-900 line-clamp-1">{c.title}</h3>
                <p className="text-[11px] text-slate-500 line-clamp-2 mt-1">{c.description}</p>
              </div>
            );
          })}
        </div>

        {/* Right Column: Selected Course Structure (Modules & Lessons) */}
        <div className="lg:col-span-2 space-y-4">
          {selectedCourse ? (
            <Card>
              {/* Course Title Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-100 gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900">{selectedCourse.title}</h2>
                    <Badge variant={selectedCourse.status === 'published' ? 'emerald' : 'amber'}>
                      {selectedCourse.status === 'published' ? 'Publicado' : 'Rascunho'}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">{selectedCourse.description}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => toggleCourseStatus(selectedCourse)}
                  >
                    {selectedCourse.status === 'published' ? 'Tornar Rascunho' : 'Publicar Curso'}
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => openModule()}
                    leftIcon={<Plus className="w-3.5 h-3.5" />}
                  >
                    Novo Módulo
                  </Button>
                  <ActionMenu label="Opções do curso" className="text-slate-500" actions={[
                    { label: 'Editar curso', icon: Pencil, onClick: () => openCourse(selectedCourse) },
                    { label: 'Excluir curso', icon: Trash2, danger: true, onClick: () => setDeleting({
                      collection: 'courses', id: selectedCourse.id, name: selectedCourse.title,
                      consequence: `Os ${modules.length} módulo(s) e ${lessons.length} aula(s) deste curso também serão apagados.`,
                    }) },
                  ]} />
                </div>
              </div>

              {/* Modules & Lessons tree */}
              <div className="pt-4 space-y-4">
                {modules.length > 0 ? (
                  modules.map((m) => {
                    const moduleLessons = lessons.filter((l) => l.moduleId === m.id);
                    return (
                      <div key={m.id} className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50/50">
                        {/* Module Header */}
                        <div className="p-3 bg-white border-b border-slate-200 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Layers className="w-4 h-4 text-blue-600" />
                            <h3 className="text-xs font-bold text-slate-900">{m.title}</h3>
                            <span className="text-[10px] text-slate-400">({moduleLessons.length} aulas)</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openLesson(m.id)}
                              leftIcon={<Plus className="w-3.5 h-3.5 text-blue-600" />}
                            >
                              Adicionar Aula
                            </Button>
                            <ActionMenu label="Opções do módulo" className="text-slate-500" actions={[
                              { label: 'Editar módulo', icon: Pencil, onClick: () => openModule(m) },
                              { label: 'Excluir módulo', icon: Trash2, danger: true, onClick: () => setDeleting({
                                collection: 'modules', id: m.id, name: m.title,
                                consequence: `As ${moduleLessons.length} aula(s) deste módulo também serão apagadas.`,
                              }) },
                            ]} />
                          </div>
                        </div>

                        {/* Lessons in this Module */}
                        <div className="p-3 space-y-2">
                          {moduleLessons.length > 0 ? (
                            moduleLessons.map((l) => (
                              <div
                                key={l.id}
                                className="p-2.5 rounded-lg bg-white border border-slate-200/80 flex items-center justify-between text-xs"
                              >
                                <div className="flex items-center gap-2.5">
                                  {l.contentType === 'video' ? (
                                    <Video className="w-4 h-4 text-emerald-600" />
                                  ) : (
                                    <FileText className="w-4 h-4 text-blue-600" />
                                  )}
                                  <div>
                                    <p className="font-semibold text-slate-900">{l.title}</p>
                                    <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-0.5">
                                      <span className="flex items-center gap-0.5">
                                        <Clock className="w-3 h-3" /> {l.estimatedDuration} min
                                      </span>
                                      <span>•</span>
                                      <span>{l.contentType === 'video' ? 'Vídeo' : 'Texto'}</span>
                                    </div>
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <Badge variant={l.status === 'published' ? 'slate' : 'amber'} size="sm">
                                    {l.status === 'published' ? 'Disponível' : 'Oculta'}
                                  </Badge>
                                  <ActionMenu label="Opções da aula" className="text-slate-500" actions={[
                                    { label: 'Editar aula', icon: Pencil, onClick: () => openLesson(m.id, l) },
                                    { label: l.status === 'published' ? 'Esconder dos alunos' : 'Mostrar aos alunos',
                                      icon: l.status === 'published' ? EyeOff : Eye, onClick: () => void toggleLessonStatus(l) },
                                    { label: 'Excluir aula', icon: Trash2, danger: true, onClick: () => setDeleting({
                                      collection: 'lessons', id: l.id, name: l.title, consequence: 'A aula some para todos os alunos.',
                                    }) },
                                  ]} />
                                </div>
                              </div>
                            ))
                          ) : (
                            <p className="text-[11px] text-slate-400 py-2 text-center">
                              Nenhuma aula neste módulo. Clique em "Adicionar Aula" acima.
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="text-center py-8 text-slate-400 text-xs">
                    Nenhum módulo criado para este curso ainda. Clique em "Novo Módulo".
                  </div>
                )}
              </div>
            </Card>
          ) : (
            <Card className="text-center py-12 text-slate-400 text-xs">
              Selecione ou crie um curso para visualizar seus módulos e aulas.
            </Card>
          )}
        </div>
      </div>

      <ConfirmDelete target={deleting} onClose={() => setDeleting(null)} onDeleted={handleDeleted} />

      {/* Modal: New Course */}
      <Modal
        isOpen={isCourseModalOpen}
        onClose={() => setIsCourseModalOpen(false)}
        title={editingCourse ? 'Editar curso' : 'Criar novo curso'}
        description="Título, capa, descrição e nível que os alunos vão ver."
      >
        <form onSubmit={handleSaveCourse} className="space-y-4 text-xs">
          <Input
            label="Título do Curso"
            placeholder="Ex: Advanced Fluency & Public Speaking"
            value={courseTitle}
            onChange={(e) => setCourseTitle(e.target.value)}
            required
          />
          <Input
            label="Imagem de capa (URL)"
            type="url"
            placeholder="https://.../imagem.jpg"
            value={courseCoverImageUrl}
            onChange={(e) => setCourseCoverImageUrl(e.target.value)}
          />
          <label className="block text-xs font-semibold text-slate-700">
            Ou envie uma imagem (PNG, JPG, WebP ou GIF; até 5 MB)
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(event) => setCourseCoverFile(event.target.files?.[0] || null)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-xs font-normal"
            />
            {courseCoverFile && (
              <span className="mt-1 block font-normal text-slate-500">
                Selecionada: {courseCoverFile.name}
              </span>
            )}
          </label>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Descrição Pedagógica</label>
            <textarea
              rows={3}
              placeholder="Descreva o público-alvo, competências desenvolvidas e expectativas..."
              value={courseDesc}
              onChange={(e) => setCourseDesc(e.target.value)}
              className="w-full rounded-lg border border-slate-300 p-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nível de Referência (CEFR)</label>
            <select
              value={courseLevel}
              onChange={(e) => setCourseLevel(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {LEVELS.map((level) => <option key={level} value={level}>{level}</option>)}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" type="button" onClick={() => setIsCourseModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              Salvar Curso
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: New Module */}
      <Modal
        isOpen={isModuleModalOpen}
        onClose={() => setIsModuleModalOpen(false)}
        title={editingModule ? 'Editar módulo' : 'Adicionar módulo'}
        description="Organize suas aulas em etapas pedagógicas estruturadas."
      >
        <form onSubmit={handleSaveModule} className="space-y-4 text-xs">
          <Input
            label="Título do Módulo"
            placeholder="Ex: Módulo 3: Presentation Skills & Storytelling"
            value={moduleTitle}
            onChange={(e) => setModuleTitle(e.target.value)}
            required
          />
          <Input
            label="Breve Resumo (opcional)"
            placeholder="Ex: Estruturas narrativas e transições em palestras"
            value={moduleDesc}
            onChange={(e) => setModuleDesc(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" type="button" onClick={() => setIsModuleModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              Salvar módulo
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: New Lesson */}
      <Modal
        isOpen={isLessonModalOpen}
        onClose={() => setIsLessonModalOpen(false)}
        title={editingLesson ? 'Editar aula' : 'Adicionar aula'}
        description="Publique uma videoaula gravada ou conteúdo em texto com exercícios."
      >
        <form onSubmit={handleSaveLesson} className="space-y-4 text-xs">
          <Input
            label="Título da Aula"
            placeholder="Ex: 3.1 The Hook: Grabbing Attention from the First Slide"
            value={lessonTitle}
            onChange={(e) => setLessonTitle(e.target.value)}
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tipo de Conteúdo</label>
              <select
                value={lessonContentType}
                onChange={(e) => setLessonContentType(e.target.value as any)}
                className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
              >
                <option value="video">Videoaula (Player Nativo)</option>
                <option value="text">Texto / Exercícios Interativos</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Duração Estimada (min)</label>
              <input
                type="number"
                value={lessonDuration}
                onChange={(e) => setLessonDuration(Number(e.target.value))}
                min={5}
                max={120}
                className="w-full rounded-lg border border-slate-300 p-2 text-xs"
              />
            </div>
          </div>

          {lessonContentType === 'video' ? (
            <div className="space-y-3">
              {videoLibrary.length > 0 && (
                <div>
                  <label htmlFor="lesson-library" className="block text-xs font-semibold text-slate-700 mb-1">Usar um vídeo da minha biblioteca</label>
                  <select id="lesson-library" className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
                    value={videoLibrary.find((m) => m.downloadUrl === lessonVideoUrl)?.id || ''}
                    onChange={(e) => setLessonVideoUrl(videoLibrary.find((m) => m.id === e.target.value)?.downloadUrl || '')}>
                    <option value="">Escolher vídeo...</option>
                    {videoLibrary.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
                  </select>
                </div>
              )}
              <Input
                label="URL do Vídeo (YouTube, Vimeo ou MP4 direto)"
                value={lessonVideoUrl}
                onChange={(e) => setLessonVideoUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... ou https://.../video.mp4"
                helperText="Suporta links do YouTube, Vimeo e vídeos MP4/WebM diretos. Para enviar do computador, use o menu Vídeos e gravação."
                required
              />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Conteúdo da Aula (Texto formatado no estilo Word)
              </label>
              <WordEditor
                value={lessonText}
                onChange={setLessonText}
                minHeight="200px"
                placeholder="Insira as frases-chave, vocabulário e exercícios..."
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" type="button" onClick={() => setIsLessonModalOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              {editingLesson ? 'Salvar aula' : 'Publicar aula'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
