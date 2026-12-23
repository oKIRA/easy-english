import React, { useState, useEffect } from 'react';
import { HardDrive, Link2, Play, Trash2, UploadCloud } from 'lucide-react';
import { collection, getDocs, doc, setDoc, deleteDoc, query, where, serverTimestamp } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { errorText } from '../../services/schedulingService';
import { fileExtension, uploadFile } from '../../services/storageService';
import { formatBytes } from '../../shared/formatBytes';
import { useAuth } from '../auth/AuthContext';
import { MediaAsset } from '../../shared/types';
import { Button } from '../../shared/design-system/Button';
import { Card } from '../../shared/design-system/Card';
import { Modal } from '../../shared/design-system/Modal';
import { Input } from '../../shared/design-system/Input';
import { VideoPlayer } from '../../shared/design-system/VideoPlayer';
import { useToast } from '../../shared/design-system/Toast';

export const TeacherMediaView: React.FC = () => {
  const { currentUser } = useAuth();
  const teacherId = currentUser?.uid || '';

  const [mediaList, setMediaList] = useState<MediaAsset[]>([]);
  const [loading, setLoading] = useState(true);

  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [source, setSource] = useState<'file' | 'link'>('file');
  const [videoTitle, setVideoTitle] = useState('');
  const [videoDesc, setVideoDesc] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [progress, setProgress] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [previewMedia, setPreviewMedia] = useState<MediaAsset | null>(null);

  const { success, error } = useToast();

  useEffect(() => {
    if (!teacherId) return;
    setLoading(true);
    getDocs(query(collection(db, 'mediaAssets'), where('teacherId', '==', teacherId)))
      .then((snap) => setMediaList(snap.docs.map((d) => ({ ...d.data(), id: d.id } as MediaAsset))))
      .catch((loadError) => error('Não foi possível carregar seus vídeos', errorText(loadError)))
      .finally(() => setLoading(false));
  }, [teacherId, error]);

  useEffect(() => {
    if (!isSubmitting) return undefined;
    // Fechar a aba no meio do envio perde o vídeo.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isSubmitting]);

  const handleSaveVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teacherId) {
      error('Não foi possível identificar o professor autenticado.');
      return;
    }
    const file = source === 'file' ? videoFile : null;
    if (source === 'file' && !file?.type.startsWith('video/')) {
      error('Escolha um arquivo de vídeo', 'Use de preferência MP4, que funciona em todos os navegadores.');
      return;
    }

    let uploaded: Awaited<ReturnType<typeof uploadFile>> | null = null;
    try {
      setIsSubmitting(true);
      setProgress(0);
      const mediaId = `media-${Date.now()}`;
      // O servidor apaga o arquivo por este caminho quando o registro é excluído (functions/src/files.js).
      const storagePath = file ? `media/${teacherId}/${mediaId}${fileExtension(file.name)}` : '';
      if (file) uploaded = await uploadFile(storagePath, file, setProgress);
      const newMedia: MediaAsset = {
        id: mediaId,
        ownerId: teacherId,
        teacherId,
        title: videoTitle.trim(),
        description: videoDesc.trim(),
        storagePath,
        downloadUrl: uploaded?.url || videoUrl.trim(),
        mimeType: file?.type || '',
        sizeBytes: file?.size || 0,
        status: 'active',
        visibility: 'all_my_students',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await setDoc(doc(db, 'mediaAssets', mediaId), {
        ...newMedia,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setMediaList((prev) => [newMedia, ...prev]);
      setIsUploadModalOpen(false);
      setVideoTitle('');
      setVideoDesc('');
      setVideoFile(null);
      setVideoUrl('');
      success('Vídeo salvo!', 'Para os alunos assistirem, use-o em uma aula no menu Meus cursos e aulas.');
    } catch (err) {
      await uploaded?.remove();
      error('Falha ao salvar o vídeo', errorText(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteVideo = async (media: MediaAsset) => {
    if (!window.confirm(`Excluir o vídeo “${media.title}”? As aulas que usam este vídeo ficarão sem ele.`)) return;
    try {
      await deleteDoc(doc(db, 'mediaAssets', media.id));
      setMediaList((prev) => prev.filter((m) => m.id !== media.id));
      success('Vídeo excluído!');
    } catch (err) {
      error('Erro ao excluir vídeo', errorText(err));
    }
  };

  const usedBytes = mediaList.reduce((sum, media) => sum + (media.sizeBytes || 0), 0);

  return (
    <div className="space-y-6 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Meus vídeos</h1>
          <p className="text-xs text-slate-500 mt-1">
            Envie vídeos do computador ou cadastre links e use-os nas aulas dos seus cursos.
          </p>
        </div>
        <Button size="sm" onClick={() => setIsUploadModalOpen(true)} leftIcon={<UploadCloud className="w-3.5 h-3.5" />}>
          Adicionar vídeo
        </Button>
      </div>

      <p className="flex items-center gap-2 text-xs text-slate-500">
        <HardDrive className="h-4 w-4 text-blue-600" /> Espaço usado pelos vídeos enviados: <strong>{formatBytes(usedBytes)}</strong>
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {mediaList.length > 0 ? (
          mediaList.map((m) => (
            <Card key={m.id} hoverable className="flex flex-col justify-between">
              <div>
                <button
                  type="button"
                  aria-label={`Assistir ${m.title}`}
                  onClick={() => setPreviewMedia(m)}
                  className="relative aspect-video w-full rounded-xl bg-slate-900 overflow-hidden group flex items-center justify-center mb-3 shadow-xs"
                >
                  <span className="w-12 h-12 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                    <Play className="w-6 h-6 ml-0.5" />
                  </span>
                </button>
                <h3 className="text-xs font-bold text-slate-900 line-clamp-1">{m.title}</h3>
                <p className="text-[11px] text-slate-500 line-clamp-2 mt-1 leading-relaxed">{m.description || 'Sem descrição.'}</p>
              </div>
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 mt-4">
                <span className="flex items-center gap-1">
                  {m.storagePath ? formatBytes(m.sizeBytes) : <><Link2 className="h-3.5 w-3.5" /> Link externo</>}
                </span>
                <button
                  type="button"
                  onClick={() => void handleDeleteVideo(m)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                  aria-label={`Excluir ${m.title}`}
                  title="Excluir vídeo"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </Card>
          ))
        ) : (
          <div className="col-span-full py-12 text-center text-slate-400 text-xs">
            {loading ? 'Carregando vídeos...' : 'Nenhum vídeo adicionado ainda.'}
          </div>
        )}
      </div>

      <Modal
        isOpen={isUploadModalOpen}
        onClose={() => !isSubmitting && setIsUploadModalOpen(false)}
        title="Adicionar vídeo"
        description="Não há limite de tamanho. Arquivos grandes demoram mais para enviar."
      >
        <form onSubmit={handleSaveVideo} className="space-y-4 text-xs">
          <Input label="Título do vídeo" value={videoTitle} onChange={(e) => setVideoTitle(e.target.value)} required />

          <div className="flex gap-2">
            {([['file', 'Enviar arquivo'], ['link', 'Usar um link']] as const).map(([id, label]) => (
              <Button key={id} type="button" size="sm" variant={source === id ? 'primary' : 'outline'}
                aria-pressed={source === id} disabled={isSubmitting} onClick={() => setSource(id)}>{label}</Button>
            ))}
          </div>

          {source === 'file' ? (
            <label className="block text-xs font-semibold text-slate-700">
              Arquivo de vídeo (de preferência MP4)
              <input type="file" accept="video/*" required disabled={isSubmitting}
                onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-xs font-normal" />
              {videoFile && <span className="mt-1 block font-normal text-slate-500">Tamanho: {formatBytes(videoFile.size)}</span>}
            </label>
          ) : (
            <Input label="Link do vídeo" type="url" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://..." helperText="YouTube, Vimeo ou link direto de um arquivo MP4/WebM." required />
          )}

          <div>
            <label htmlFor="video-description" className="block text-xs font-semibold text-slate-700 mb-1">Descrição (opcional)</label>
            <textarea id="video-description" rows={3} value={videoDesc} onChange={(e) => setVideoDesc(e.target.value)}
              className="w-full rounded-lg border border-slate-300 p-2 text-xs" />
          </div>

          {isSubmitting && source === 'file' && (
            <div role="status">
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full bg-blue-600 transition-all" style={{ width: `${progress}%` }} />
              </div>
              <p className="mt-1 text-slate-500">Enviando: {progress}%. Não feche esta página.</p>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" type="button" disabled={isSubmitting} onClick={() => setIsUploadModalOpen(false)}>Cancelar</Button>
            <Button type="submit" isLoading={isSubmitting}>Salvar vídeo</Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(previewMedia)}
        onClose={() => setPreviewMedia(null)}
        title={previewMedia?.title || 'Vídeo'}
        maxWidth="3xl"
      >
        {previewMedia && (
          <div className="space-y-4">
            {previewMedia.downloadUrl
              ? <VideoPlayer src={previewMedia.downloadUrl} title={previewMedia.title} />
              : <p className="text-sm text-slate-500">Este vídeo não tem um link de reprodução.</p>}
            {previewMedia.description && <p className="text-xs text-slate-600">{previewMedia.description}</p>}
          </div>
        )}
      </Modal>
    </div>
  );
};
