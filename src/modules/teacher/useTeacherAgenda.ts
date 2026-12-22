import { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDoc, getDocs, onSnapshot, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { AvailabilitySlot, Booking } from '../../shared/types';
import { errorText, getGoogleAgenda, GoogleAgendaEvent } from '../../services/schedulingService';

export function startOfWeek(weekOffset: number): Date {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7) + weekOffset * 7);
  return date;
}

const byStart = (left: { startAt: string }, right: { startAt: string }) =>
  new Date(left.startAt).getTime() - new Date(right.startAt).getTime();

/** Aulas e horários em tempo real, mais os compromissos do Google da semana exibida. */
export function useTeacherAgenda(teacherId: string) {
  const [weekOffset, setWeekOffset] = useState(0);
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [studentNames, setStudentNames] = useState<Record<string, string>>({});
  const [googleEvents, setGoogleEvents] = useState<GoogleAgendaEvent[]>([]);
  const [googleConnected, setGoogleConnected] = useState<boolean | null>(null);
  const [googleError, setGoogleError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!teacherId) return undefined;
    setLoading(true);
    setLoadError('');
    const fail = (error: Error) => {
      console.error('Failed to load teacher agenda:', error);
      setLoadError(error.message);
      setLoading(false);
    };
    const stopSlots = onSnapshot(
      query(collection(db, 'availabilitySlots'), where('teacherId', '==', teacherId)),
      (snapshot) => setSlots(snapshot.docs
        .map((item) => ({ ...item.data(), id: item.id } as AvailabilitySlot)).sort(byStart)),
      fail
    );
    const stopBookings = onSnapshot(
      query(collection(db, 'bookings'), where('teacherId', '==', teacherId)),
      (snapshot) => {
        setBookings(snapshot.docs.map((item) => ({ ...item.data(), id: item.id } as Booking)).sort(byStart));
        setLoading(false);
      },
      fail
    );
    return () => { stopSlots(); stopBookings(); };
  }, [teacherId]);

  // As regras só liberam ao professor o perfil de quem está vinculado a ele.
  const studentKey = useMemo(
    () => [...new Set(bookings.map((booking) => booking.studentId))].sort().join(','), [bookings]
  );
  useEffect(() => {
    if (!teacherId || !studentKey) return undefined;
    let active = true;
    async function loadNames() {
      const relationships = await getDocs(query(
        collection(db, 'teacherStudentRelationships'),
        where('teacherId', '==', teacherId),
        where('status', '==', 'active')
      ));
      const linked = new Set(relationships.docs.map((item) => String(item.data().studentId)));
      const students = await Promise.allSettled(studentKey.split(',')
        .filter((id) => linked.has(id)).map((id) => getDoc(doc(db, 'users', id))));
      if (!active) return;
      setStudentNames(Object.fromEntries(students.flatMap((item) => (
        item.status === 'fulfilled' && item.value.exists()
          ? [[item.value.id, String(item.value.data().name || '')]] : []
      ))));
    }
    loadNames().catch((error) => console.error('Failed to load student names:', error));
    return () => { active = false; };
  }, [teacherId, studentKey]);

  useEffect(() => {
    if (!teacherId) return undefined;
    let active = true;
    const start = startOfWeek(weekOffset);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    setGoogleEvents([]);
    setGoogleError('');
    getGoogleAgenda({ timeMin: start.toISOString(), timeMax: end.toISOString() })
      .then((result) => {
        if (!active) return;
        setGoogleConnected(result.connected);
        setGoogleEvents(result.events);
      })
      .catch((error) => { if (active) setGoogleError(errorText(error)); });
    return () => { active = false; };
  }, [teacherId, weekOffset]);

  const toggleSlot = (slot: AvailabilitySlot) => updateDoc(doc(db, 'availabilitySlots', slot.id), {
    status: slot.status === 'blocked' ? 'available' : 'blocked',
    updatedAt: serverTimestamp(),
  });

  return {
    weekOffset, setWeekOffset, slots, bookings, studentNames,
    googleEvents, googleConnected, googleError, loadError, loading, toggleSlot,
  };
}

export type TeacherAgenda = ReturnType<typeof useTeacherAgenda>;
