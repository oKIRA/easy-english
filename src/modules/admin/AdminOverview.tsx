import React, { useState, useEffect } from 'react';
import { Users, CalendarCheck2 } from 'lucide-react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { StatCard } from '../../shared/design-system/StatCard';
import { Button } from '../../shared/design-system/Button';
import { useToast } from '../../shared/design-system/Toast';
import { useAuth } from '../auth/AuthContext';
import { TeacherWeekCalendar } from '../teacher/TeacherWeekCalendar';
import { useTeacherAgenda } from '../teacher/useTeacherAgenda';

export const AdminOverview: React.FC<{ onNavigate: (viewId: string) => void }> = ({ onNavigate }) => {
  const { currentUser } = useAuth();
  const agenda = useTeacherAgenda(currentUser?.uid || '');
  const [stats, setStats] = useState({ studentsCount: 0, confirmedBookings: 0 });
  const [loading, setLoading] = useState(true);
  const { error } = useToast();

  useEffect(() => {
    async function loadStats() {
      try {
        const [studentsSnap, bookingsSnap] = await Promise.all([
          getDocs(query(collection(db, 'users'), where('role', '==', 'student'))),
          getDocs(query(collection(db, 'bookings'), where('status', '==', 'confirmed'))),
        ]);
        setStats({ studentsCount: studentsSnap.size, confirmedBookings: bookingsSnap.size });
      } catch (e) {
        console.error('Failed to load admin overview:', e);
        error('Não foi possível carregar os dados da visão geral', String(e));
      } finally {
        setLoading(false);
      }
    }
    void loadStats();
  }, [error]);

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Agenda e alunos</h1>
          <p className="text-xs text-slate-500 mt-1">
            Acompanhe suas aulas da semana e acesse seus alunos.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            onClick={() => onNavigate('schedule')}
            leftIcon={<CalendarCheck2 className="w-3.5 h-3.5" />}
          >
            Abrir Agenda
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onNavigate('students')}
            leftIcon={<Users className="w-3.5 h-3.5" />}
          >
            Ver Alunos
          </Button>
        </div>
      </div>

      <TeacherWeekCalendar agenda={agenda} onConnectGoogle={() => onNavigate('integrations')} />

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <StatCard
          title="Alunos"
          value={loading ? '—' : stats.studentsCount}
          icon={<Users className="w-5 h-5" />}
          color="blue"
          subtitle="Matriculados"
        />
        <StatCard
          title="Aulas Marcadas"
          value={loading ? '—' : stats.confirmedBookings}
          icon={<CalendarCheck2 className="w-5 h-5" />}
          color="emerald"
          subtitle="Confirmadas"
        />
      </div>
    </div>
  );
};
