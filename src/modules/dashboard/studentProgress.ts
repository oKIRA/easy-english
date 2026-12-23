import { useEffect, useState } from 'react';
import { deleteField, doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { DashboardAppearance } from '../../shared/types';

export const lessonKey = (lessonId: string) => `lesson-${lessonId}`;

/** O que o aluno já marcou como feito (chave do item -> data em que marcou) e a aparência que ele escolheu. */
export function useStudentProgress(studentId: string) {
  const [done, setDone] = useState<Record<string, string>>({});
  const [appearance, setAppearance] = useState<DashboardAppearance>({});
  const [progressError, setProgressError] = useState('');
  useEffect(() => {
    setDone({});
    setAppearance({});
    setProgressError('');
    if (!studentId) return undefined;
    return onSnapshot(doc(db, 'studentProgress', studentId),
      (snapshot) => {
        setDone(snapshot.data()?.done || {});
        setAppearance(snapshot.data()?.appearance || {});
      },
      (error) => setProgressError(error.message));
  }, [studentId]);

  const setItemDone = (key: string, isDone: boolean) => setDoc(doc(db, 'studentProgress', studentId), {
    studentId,
    done: { [key]: isDone ? new Date().toISOString() : deleteField() },
    updatedAt: serverTimestamp(),
  }, { merge: true });

  /** Grava só o que mudou. */
  const saveAppearance = (next: DashboardAppearance) => setDoc(doc(db, 'studentProgress', studentId), {
    studentId, appearance: next, updatedAt: serverTimestamp(),
  }, { merge: true });

  return { done, setItemDone, appearance, saveAppearance, progressError };
}
