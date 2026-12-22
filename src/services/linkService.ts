import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../infrastructure/firebase/firebase';

export interface LinkRequest {
  id: string;
  teacherId: string;
  teacherName: string;
  studentId: string | null;
  studentName: string;
  studentEmail: string;
  initiatedBy: 'student' | 'teacher';
  message: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  createdAt: string;
}

export interface TeacherOption {
  id: string;
  name: string;
  photoURL: string | null;
  bio: string;
  specialties: string[];
}

const functions = getFunctions(app, 'us-west1');

function callable<Input, Output>(name: string) {
  const invoke = httpsCallable<Input, Output>(functions, name);
  return async (input: Input): Promise<Output> => (await invoke(input)).data;
}

export const getTeachers = callable<Record<string, never>, { teachers: TeacherOption[] }>('getTeachers');
export const requestTeacher = callable<{ teacherId: string; message: string }, { emailSent: boolean }>('requestTeacher');
export const inviteStudent = callable<{ email: string; message: string }, { emailSent: boolean }>('inviteStudent');
export const respondLinkRequest = callable<{
  requestId: string; action: 'accept' | 'decline' | 'cancel';
}, { status: LinkRequest['status'] }>('respondLinkRequest');
