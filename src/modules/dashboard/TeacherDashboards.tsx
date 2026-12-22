import React, { useEffect, useState } from 'react';
import { collection, getDocs, doc, getDoc, query, where } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { errorText } from '../../services/schedulingService';
import { User } from '../../shared/types';
import { Card } from '../../shared/design-system/Card';
import { useToast } from '../../shared/design-system/Toast';
import { useAuth } from '../auth/AuthContext';
import { StudentDashboard } from './StudentDashboard';

export const TeacherDashboards: React.FC = () => {
  const { currentUser, activeRole } = useAuth();
  const teacherId = currentUser?.uid || '';
  const [students, setStudents] = useState<User[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const { error } = useToast();

  useEffect(() => {
    let active = true;
    async function loadStudents(): Promise<User[]> {
      if (activeRole === 'admin') {
        const all = await getDocs(query(collection(db, 'users'), where('role', '==', 'student')));
        return all.docs.map((item) => ({ ...item.data(), uid: item.id } as User));
      }
      const links = await getDocs(query(
        collection(db, 'teacherStudentRelationships'), where('teacherId', '==', teacherId), where('status', '==', 'active')
      ));
      const found = await Promise.all(links.docs.map((link) => getDoc(doc(db, 'users', String(link.data().studentId)))));
      return found.filter((item) => item.exists()).map((item) => ({ ...item.data(), uid: item.id } as User));
    }
    if (!teacherId) return undefined;
    loadStudents()
      .then((list) => {
        if (!active) return;
        list.sort((left, right) => left.name.localeCompare(right.name));
        setStudents(list);
        setSelectedId((current) => current || list[0]?.uid || '');
      })
      .catch((loadError) => { if (active) error('Não foi possível carregar os alunos', errorText(loadError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [teacherId, activeRole, error]);

  const student = students.find((item) => item.uid === selectedId);
  if (!student) {
    return (
      <Card className="py-10 text-center text-xs text-slate-500">
        {loading ? 'Carregando alunos...' : 'Você ainda não tem alunos vinculados. Convide-os no menu Alunos.'}
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      <div className="max-w-sm">
        <label htmlFor="dashboard-student" className="mb-1 block text-xs font-semibold text-slate-700">Aluno</label>
        <select id="dashboard-student" value={selectedId} onChange={(event) => setSelectedId(event.target.value)}
          className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs">
          {students.map((item) => <option key={item.uid} value={item.uid}>{item.name || item.email}</option>)}
        </select>
      </div>
      <StudentDashboard key={student.uid} mode="teacher" studentId={student.uid} studentName={student.name}
        teacherId={activeRole === 'admin' ? student.activeTeacherId || '' : teacherId} />
    </div>
  );
};
