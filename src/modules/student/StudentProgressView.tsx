import React, { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { useAuth } from '../auth/AuthContext';
import { StudentDashboard } from '../dashboard/StudentDashboard';

export const StudentProgressView: React.FC = () => {
  const { currentUser } = useAuth();
  const studentId = currentUser?.uid || '';
  const [teacherId, setTeacherId] = useState('');

  useEffect(() => {
    if (!studentId) return undefined;
    return onSnapshot(doc(db, 'users', studentId),
      (snapshot) => setTeacherId(String(snapshot.data()?.activeTeacherId || '')),
      (error) => console.error('Failed to load student profile:', error));
  }, [studentId]);

  return (
    <div className="space-y-6 text-left">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Meu dashboard</h1>
        <p className="mt-1 text-xs text-slate-500">Marque as aulas e tarefas que você já fez. Seu professor acompanha por aqui.</p>
      </div>
      {studentId && (
        <StudentDashboard mode="student" studentId={studentId} studentName={currentUser?.name || ''} teacherId={teacherId} />
      )}
    </div>
  );
};
