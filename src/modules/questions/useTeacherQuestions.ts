import { useEffect, useRef, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { useToast } from '../../shared/design-system/Toast';
import { StudentQuestion } from '../../shared/types';

/** Perguntas em tempo real; cada pergunta nova aparece na hora como aviso vermelho. */
export function useTeacherQuestions(teacherId: string | null) {
  const [questions, setQuestions] = useState<StudentQuestion[]>([]);
  const known = useRef<Set<string> | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    known.current = null;
    setQuestions([]);
    if (!teacherId) return undefined;
    return onSnapshot(
      query(collection(db, 'studentQuestions'), where('teacherId', '==', teacherId)),
      (snapshot) => {
        const list = snapshot.docs.map((item) => ({ ...item.data(), id: item.id } as StudentQuestion))
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
        // Na primeira carga o contador já mostra as pendentes; só avisa o que chegar depois.
        if (known.current) {
          list.filter((item) => item.status === 'open' && !known.current!.has(item.id)).forEach((item) => toast({
            type: 'error', title: `Nova pergunta de ${item.studentName}`, message: item.question.slice(0, 140), duration: 12000,
          }));
        }
        known.current = new Set(list.map((item) => item.id));
        setQuestions(list);
      },
      (loadError) => console.error('Failed to load student questions:', loadError),
    );
  }, [teacherId, toast]);

  return questions;
}
