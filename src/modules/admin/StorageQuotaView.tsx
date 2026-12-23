import React, { useState, useEffect } from 'react';
import { HardDrive } from 'lucide-react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { errorText } from '../../services/schedulingService';
import { formatBytes } from '../../shared/formatBytes';
import { MediaAsset, User } from '../../shared/types';
import { Card, CardHeader } from '../../shared/design-system/Card';
import { useToast } from '../../shared/design-system/Toast';

interface Usage { id: string; name: string; videos: number; bytes: number }

/** Quanto espaço os vídeos enviados ocupam. Não há limite: o Google cobra o que passar da cota gratuita. */
export const StorageQuotaView: React.FC = () => {
  const [usage, setUsage] = useState<Usage[]>([]);
  const [loading, setLoading] = useState(true);
  const { error } = useToast();

  useEffect(() => {
    Promise.all([getDocs(collection(db, 'users')), getDocs(collection(db, 'mediaAssets'))])
      .then(([users, media]) => {
        const names = new Map(users.docs.map((d) => [d.id, (d.data() as User).name || (d.data() as User).email]));
        const byTeacher = new Map<string, Usage>();
        media.docs.map((d) => d.data() as MediaAsset).filter((item) => item.storagePath).forEach((item) => {
          const row = byTeacher.get(item.teacherId)
            || { id: item.teacherId, name: names.get(item.teacherId) || 'Professor removido', videos: 0, bytes: 0 };
          byTeacher.set(item.teacherId, { ...row, videos: row.videos + 1, bytes: row.bytes + (item.sizeBytes || 0) });
        });
        setUsage([...byTeacher.values()].sort((left, right) => right.bytes - left.bytes));
      })
      .catch((loadError) => error('Não foi possível carregar o uso de armazenamento', errorText(loadError)))
      .finally(() => setLoading(false));
  }, [error]);

  const total = usage.reduce((sum, row) => sum + row.bytes, 0);

  return (
    <div className="space-y-6 text-left">
      <div>
        <h1 className="text-xl font-bold text-slate-900 tracking-tight">Armazenamento de vídeos</h1>
        <p className="text-xs text-slate-500 mt-1">
          Os vídeos não têm limite de tamanho nem prazo. O Google cobra o que passar da cota gratuita do Firebase.
        </p>
      </div>

      <Card>
        <CardHeader title="Espaço usado por professor" subtitle="Vídeos enviados do computador; links externos não ocupam espaço"
          icon={<HardDrive className="w-5 h-5 text-blue-600" />}
          action={<span className="text-xl font-bold text-slate-900">{loading ? '—' : formatBytes(total)}</span>} />
        {usage.length ? (
          <ul className="divide-y divide-slate-100 text-xs">
            {usage.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-3">
                <span className="font-semibold text-slate-900">{row.name}</span>
                <span className="text-slate-500">{row.videos} vídeo(s) · {formatBytes(row.bytes)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-6 text-center text-xs text-slate-400">{loading ? 'Carregando...' : 'Nenhum vídeo enviado ainda.'}</p>
        )}
      </Card>
    </div>
  );
};
