import { User } from './types';

/** O administrador também atua como professor (padrão) ou como aluno. */
export type RoleOption = 'student' | 'teacher' | 'admin_teacher' | 'admin_student';

export const ROLE_LABELS: Record<RoleOption, string> = {
  student: 'Aluno',
  teacher: 'Professor',
  admin_teacher: 'Professor administrador',
  admin_student: 'Aluno administrador',
};

type RoleFields = Pick<User, 'role' | 'adminProfile'>;

export function roleOptionOf({ role, adminProfile }: RoleFields): RoleOption {
  if (role !== 'admin') return role;
  return adminProfile === 'student' ? 'admin_student' : 'admin_teacher';
}

export function roleFieldsOf(option: RoleOption): RoleFields {
  if (option === 'admin_teacher') return { role: 'admin', adminProfile: 'teacher' };
  if (option === 'admin_student') return { role: 'admin', adminProfile: 'student' };
  return { role: option };
}

export const isStudent = (user: RoleFields) => ['student', 'admin_student'].includes(roleOptionOf(user));
export const canTeach = (user: RoleFields) => !isStudent(user);
