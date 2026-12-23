import { describe, expect, it } from 'vitest';
import { canTeach, isStudent, ROLE_LABELS, RoleOption, roleFieldsOf, roleOptionOf } from '../shared/roles';

describe('papéis', () => {
  it('converte cada opção nos campos do usuário e de volta', () => {
    (Object.keys(ROLE_LABELS) as RoleOption[]).forEach((option) => expect(roleOptionOf(roleFieldsOf(option))).toBe(option));
  });
  it('administrador sem perfil definido continua sendo professor', () => {
    expect(roleOptionOf({ role: 'admin' })).toBe('admin_teacher');
    expect(canTeach({ role: 'admin' })).toBe(true);
  });
  it('aluno administrador é aluno e não dá aulas', () => {
    expect(isStudent({ role: 'admin', adminProfile: 'student' })).toBe(true);
    expect(canTeach({ role: 'admin', adminProfile: 'student' })).toBe(false);
  });
  it('o perfil só vale para administradores', () => {
    expect(roleOptionOf({ role: 'teacher', adminProfile: 'student' })).toBe('teacher');
  });
});
