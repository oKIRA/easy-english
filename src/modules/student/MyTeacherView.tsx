import React, { useState, useEffect } from 'react';
import {
  Calendar,
  Lock,
} from 'lucide-react';
import { collection, getDocs, query, where, doc, getDoc } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { useAuth } from '../auth/AuthContext';
import { TeacherProfile, User } from '../../shared/types';
import { Button } from '../../shared/design-system/Button';
import { Card } from '../../shared/design-system/Card';
import { Badge } from '../../shared/design-system/Badge';
import { LinkRequestList, usePendingLinkRequests } from '../../shared/components/LinkRequestList';
import { TeacherDirectory } from './TeacherDirectory';

export const MyTeacherView: React.FC<{ onNavigate: (viewId: string) => void }> = ({ onNavigate }) => {
  const { currentUser } = useAuth();
  const studentId = currentUser?.uid;

  const [teacher, setTeacher] = useState<User | null>(null);
  const [profile, setProfile] = useState<TeacherProfile | null>(null);
  const [assignedDate, setAssignedDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const requests = usePendingLinkRequests();

  useEffect(() => {
    async function loadMyTeacher() {
      if (!studentId) {
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const relSnap = await getDocs(
          query(
            collection(db, 'teacherStudentRelationships'),
            where('studentId', '==', studentId),
            where('status', '==', 'active')
          )
        );

        let tId: string | null = null;
        relSnap.forEach((d) => {
          tId = d.data().teacherId;
          if (d.data().assignedAt) setAssignedDate(d.data().assignedAt);
        });

        if (tId) {
          const uDoc = await getDoc(doc(db, 'users', tId));
          if (uDoc.exists()) setTeacher({ uid: uDoc.id, ...uDoc.data() } as User);

          const pDoc = await getDoc(doc(db, 'teacherProfiles', tId));
          if (pDoc.exists()) setProfile(pDoc.data() as TeacherProfile);
        } else {
          setTeacher(null);
          setProfile(null);
          setAssignedDate(null);
        }
      } catch (e) {
        console.warn('Teacher fetch preview', e);
      } finally {
        setLoading(false);
      }
    }
    loadMyTeacher();
  }, [studentId, reloadKey]);

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Meu Professor Mentor</h1>
          <p className="text-xs text-slate-500 mt-1">
            Plano pedagógico individualizado. Peça para ser aluno de um professor ou responda aos convites que receber.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => onNavigate('booking')}
          disabled={!teacher}
          leftIcon={<Calendar className="w-3.5 h-3.5" />}
        >
          Agendar aula
        </Button>
      </div>

      <LinkRequestList requests={requests} onAccepted={() => setReloadKey((key) => key + 1)} />

      {teacher ? (
        <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50/50 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-blue-900 font-medium">
            <Lock className="w-4 h-4 text-blue-600 shrink-0" />
            <span>
              {assignedDate
                ? `Vínculo acadêmico ativo desde ${new Date(assignedDate).toLocaleDateString('pt-BR')}`
                : 'Vínculo acadêmico ativo'}
            </span>
          </div>
          <Badge variant="blue" size="sm">Mentoria ativa</Badge>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-5 text-center text-xs text-slate-500">
          {loading ? 'Carregando vínculo...' : 'Você ainda não foi vinculado a um professor.'}
        </div>
      )}

      {/* Teacher Profile Card */}
      {teacher && (
        <Card className="space-y-5">
          <div className="flex flex-col sm:flex-row items-start gap-4">
            <div className="w-20 h-20 rounded-2xl bg-gradient-to-tr from-slate-900 via-blue-900 to-indigo-900 text-white flex items-center justify-center font-bold text-3xl shadow-lg shrink-0">
              {teacher?.name ? teacher.name.charAt(0) : '?'}
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900">{teacher?.name || 'Professor não informado'}</h2>
                {teacher && <Badge variant="emerald" size="sm" dot>Professor vinculado</Badge>}
              </div>
              <p className="text-xs text-slate-500 font-medium">{teacher?.email || 'E-mail não informado'}</p>
            </div>
          </div>

          <div className="space-y-3 pt-3 border-t border-slate-100">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Apresentação Profissional</h3>
            <p className="text-xs text-slate-700 leading-relaxed">
              {profile?.bio || 'Não informado'}
            </p>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Especialidades & Metodologia</h3>
            <div className="flex flex-wrap gap-1.5">
              {(profile?.specialties || []).map((s) => (
                <Badge key={s} variant="slate">
                  {s}
                </Badge>
              ))}
              {!profile?.specialties?.length && <span className="text-xs text-slate-500">Não informado</span>}
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Idiomas de Instrução</h3>
            <div className="flex flex-wrap gap-2 text-xs text-slate-700">
              {(profile?.languages || []).map((l) => (
                <span key={l} className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-medium">
                  {l}
                </span>
              ))}
              {!profile?.languages?.length && <span className="text-xs text-slate-500">Não informado</span>}
            </div>
          </div>
        </Card>
      )}

      {!loading && <TeacherDirectory currentTeacherId={teacher?.uid} requests={requests} />}
    </div>
  );
};
