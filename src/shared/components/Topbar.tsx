import React from 'react';
import { BookOpen, LogOut, Menu, ShieldCheck, UserCheck } from 'lucide-react';
import { useAuth } from '../../modules/auth/AuthContext';
import { Badge } from '../design-system/Badge';
import { ROLE_LABELS, roleOptionOf } from '../roles';

export interface TopbarProps {
  currentViewTitle?: string;
  onMenuToggle?: () => void;
  /** Perguntas de alunos esperando resposta. */
  openQuestions?: number;
  onOpenQuestions?: () => void;
}

export const Topbar: React.FC<TopbarProps> = ({
  currentViewTitle = 'Visão geral',
  onMenuToggle,
  openQuestions = 0,
  onOpenQuestions,
}) => {
  const { currentUser, activeRole, isAdmin, signOut } = useAuth();

  const roleConfigs = {
    admin: { label: currentUser ? ROLE_LABELS[roleOptionOf(currentUser)] : 'Administrador', badge: 'rose' as const, icon: <ShieldCheck className="w-3.5 h-3.5" /> },
    teacher: { label: 'Professor', badge: 'emerald' as const, icon: <BookOpen className="w-3.5 h-3.5" /> },
    student: { label: 'Aluno', badge: 'blue' as const, icon: <UserCheck className="w-3.5 h-3.5" /> },
  };
  const currentRoleBadge = roleConfigs[isAdmin ? 'admin' : activeRole];
  const initials = currentUser?.name
    ? currentUser.name
        .split(' ')
        .map((namePart) => namePart[0])
        .slice(0, 2)
        .join('')
    : 'EE';

  return (
    <header className="sticky top-0 z-30 flex h-16 w-full items-center justify-between border-b border-[#E2E8F0] bg-white px-4 md:px-8">
      <div className="flex min-w-0 flex-1 items-center gap-4">
        {onMenuToggle && (
          <button
            onClick={onMenuToggle}
            className="md:hidden rounded-xl p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
            aria-label="Abrir menu lateral"
          >
            <Menu className="h-5 w-5" />
          </button>
        )}

        <div className="flex min-w-0 flex-col text-left">
          <div className="hidden items-center gap-1.5 text-[11px] font-medium text-slate-400 sm:flex">
            <span>Easy English</span>
            <span>/</span>
            <span className="font-medium capitalize text-slate-600">{currentViewTitle}</span>
          </div>
          <h1 className="truncate text-sm font-bold leading-tight tracking-tight text-slate-900">{currentViewTitle}</h1>
        </div>

      </div>

      <div className="ml-3 flex shrink-0 items-center gap-2 sm:gap-3">
        <Badge variant={currentRoleBadge.badge} size="sm">
          <span className="flex items-center gap-1">
            {currentRoleBadge.icon}
            <span className="hidden sm:inline">{currentRoleBadge.label}</span>
          </span>
        </Badge>

        <div className="relative">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white shadow-xs"
            title={currentUser?.name || 'Perfil'}
            aria-label={`Usuário ${currentUser?.name || ''}`}
          >
            {initials}
          </div>
          {openQuestions > 0 && (
            <button
              onClick={onOpenQuestions}
              title="Ver perguntas dos alunos"
              aria-label={`${openQuestions} pergunta(s) de alunos para responder`}
              className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white ring-2 ring-white hover:bg-rose-700"
            >
              {openQuestions > 99 ? '99+' : openQuestions}
            </button>
          )}
        </div>

        <button
          onClick={() => signOut()}
          className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-rose-600"
          title="Sair"
          aria-label="Sair da conta"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
};
