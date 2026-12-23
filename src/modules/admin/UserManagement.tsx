import React, { useState, useEffect } from 'react';
import {
  Users,
  Search,
  UserPlus,
  Shield,
  GraduationCap,
  CheckCircle,
  XCircle,
  MoreVertical,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  collection,
  getDoc,
  getDocs,
  deleteField,
  doc,
  deleteDoc,
  updateDoc,
  setDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS, RoleOption, roleFieldsOf, roleOptionOf } from '../../shared/roles';
import { User, UserRole, UserStatus } from '../../shared/types';
import { Button } from '../../shared/design-system/Button';
import { Badge } from '../../shared/design-system/Badge';
import { Input } from '../../shared/design-system/Input';
import { Modal } from '../../shared/design-system/Modal';
import { useToast } from '../../shared/design-system/Toast';
import { deleteUser } from '../../services/adminService';
import { errorText } from '../../services/schedulingService';

interface UserInvitation {
  name: string;
  email: string;
  role: UserRole;
  specialties?: string[];
  createdAt: string;
}

export const UserManagement: React.FC = () => {
  const [users, setUsers] = useState<User[]>([]);
  const [invitations, setInvitations] = useState<UserInvitation[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | RoleOption>('all');
  const [loading, setLoading] = useState(true);

  const [isCreateInvitationOpen, setIsCreateInvitationOpen] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'teacher' | 'student'>('teacher');
  const [specialties, setSpecialties] = useState('Business English, Conversação');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [userToReset, setUserToReset] = useState<User | null>(null);
  const [isResetting, setIsResetting] = useState(false);
  const [userToDelete, setUserToDelete] = useState<User | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  const { success, error } = useToast();
  const { currentUser } = useAuth();

  const loadUsers = async () => {
    try {
      setLoading(true);
      const [snap, invitationSnap] = await Promise.all([
        getDocs(collection(db, 'users')),
        getDocs(collection(db, 'userInvitations')),
      ]);
      const list: User[] = [];
      snap.forEach((d) => list.push({ uid: d.id, ...d.data() } as User));
      const invitationList: UserInvitation[] = [];
      invitationSnap.forEach((d) => invitationList.push(d.data() as UserInvitation));
      setUsers(list);
      setInvitations(invitationList);
    } catch (err) {
      setUsers([]);
      setInvitations([]);
      error('Não foi possível carregar os usuários', String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleRoleChange = async (userId: string, option: RoleOption) => {
    const fields = roleFieldsOf(option);
    try {
      await updateDoc(doc(db, 'users', userId), {
        role: fields.role,
        adminProfile: fields.adminProfile ?? deleteField(),
        updatedAt: serverTimestamp(),
      });

      // If promoted to teacher, create teacher profile if not present
      const profileRef = doc(db, 'teacherProfiles', userId);
      const teaches = option === 'teacher' || option === 'admin_teacher';
      if (teaches && !(await getDoc(profileRef)).exists()) {
        await setDoc(
          profileRef,
          {
            teacherId: userId,
            bio: '',
            specialties: [],
            languages: [],
            timezone: 'America/Sao_Paulo',
            bookingSettings: {
              slotDurationMinutes: 45,
              advanceNoticeHours: 12,
              cancellationNoticeHours: 24,
              maxAdvanceDays: 30,
            },
            isAcceptingStudents: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }
        );
      }

      setUsers((prev) =>
        prev.map((u) => (u.uid === userId ? { ...u, adminProfile: undefined, ...fields } : u))
      );
      success('Papel atualizado com sucesso!', userId === currentUser?.uid
        ? 'Atualize a página para usar as telas do novo papel.'
        : `Usuário agora é ${ROLE_LABELS[option].toLowerCase()}.`);
    } catch (err) {
      error('Falha ao atualizar papel', String(err));
    }
  };

  const handleStatusChange = async (userId: string, newStatus: UserStatus) => {
    try {
      await updateDoc(doc(db, 'users', userId), {
        status: newStatus,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) =>
        prev.map((u) => (u.uid === userId ? { ...u, status: newStatus } : u))
      );
      success('Status atualizado com sucesso!', `Conta agora está ${newStatus}.`);
    } catch (err) {
      error('Falha ao alterar status', String(err));
    }
  };

  const handleCreateTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteName || !inviteEmail) {
      error('Preencha nome e e-mail');
      return;
    }

    try {
      setIsSubmitting(true);
      const normalizedEmail = inviteEmail.trim().toLowerCase();
      if (users.some((user) => user.email.toLowerCase() === normalizedEmail)) {
        error('Este e-mail já possui uma conta na plataforma.');
        return;
      }
      if (invitations.some((invitation) => invitation.email === normalizedEmail)) {
        error('Já existe um convite pendente para este e-mail.');
        return;
      }

      const invitation: UserInvitation = {
        name: inviteName,
        email: normalizedEmail,
        role: inviteRole,
        specialties: inviteRole === 'teacher'
          ? specialties.split(',').map((specialty) => specialty.trim()).filter(Boolean)
          : [],
        createdAt: new Date().toISOString(),
      };

      await setDoc(doc(db, 'userInvitations', normalizedEmail), {
        ...invitation,
        createdBy: currentUser?.uid,
        createdAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'auditLogs', `log-${Date.now()}`), {
        actorId: currentUser?.uid,
        actorName: currentUser?.name || 'Administrador',
        action: inviteRole === 'teacher' ? 'INVITE_TEACHER' : 'INVITE_STUDENT',
        entityType: 'userInvitations',
        entityId: normalizedEmail,
        metadata: { name: inviteName, email: normalizedEmail, role: inviteRole },
        createdAt: new Date().toISOString(),
      });

      setInvitations((previous) => [invitation, ...previous]);
      setIsCreateInvitationOpen(false);
      setInviteName('');
      setInviteEmail('');
      success(
        'Convite criado',
        `Peça para ${normalizedEmail} entrar com a própria conta Google para ativar o perfil de ${inviteRole === 'teacher' ? 'professor' : 'aluno'}.`
      );
    } catch (err) {
      error('Erro ao cadastrar professor', String(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelInvitation = async (email: string) => {
    try {
      await deleteDoc(doc(db, 'userInvitations', email));
      setInvitations((previous) => previous.filter((invitation) => invitation.email !== email));
      success('Convite cancelado.');
    } catch (err) {
      error('Não foi possível cancelar o convite', String(err));
    }
  };

  const handleResetUserProfile = async () => {
    if (!userToReset) return;

    try {
      setIsResetting(true);
      const deletedDocuments = await deleteUser({ userId: userToReset.uid, keepAccount: true });
      success('Perfil resetado', `${deletedDocuments} registro(s) associado(s) foram apagados. A conta foi mantida.`);
      setUserToReset(null);
    } catch (err) {
      error('Não foi possível resetar o perfil', errorText(err));
    } finally {
      setIsResetting(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!userToDelete) return;
    try {
      setIsDeleting(true);
      const deleted = await deleteUser({ userId: userToDelete.uid, keepAccount: false });
      setUsers((previous) => previous.filter((user) => user.uid !== userToDelete.uid));
      success('Usuário excluído', `Conta, login e ${deleted} registro(s) associado(s) foram apagados.`);
      setUserToDelete(null);
    } catch (err) {
      error('Não foi possível excluir o usuário', errorText(err));
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    const matchesSearch =
      u.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesRole = roleFilter === 'all' || roleOptionOf(u) === roleFilter;
    return matchesSearch && matchesRole;
  });

  return (
    <div className="space-y-6 text-left">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">Gestão de Usuários & Professores</h1>
          <p className="text-xs text-slate-500 mt-1">
            Administre papéis, status de contas e crie novos perfis docentes com privilégios verificados.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => setIsCreateInvitationOpen(true)}
          leftIcon={<UserPlus className="w-3.5 h-3.5" />}
        >
          Convidar Usuário
        </Button>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3 items-center justify-between bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
        <div className="w-full sm:w-80">
          <Input
            placeholder="Buscar por nome ou e-mail..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            leftIcon={<Search className="w-4 h-4 text-slate-400" />}
          />
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <span className="text-xs text-slate-500 font-medium">Filtrar por Papel:</span>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as any)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">Todos os Papéis</option>
            {Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      </div>

      {/* Users Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
          <thead className="bg-slate-50 font-semibold text-slate-700">
            <tr>
              <th className="px-4 py-3">Usuário</th>
              <th className="px-4 py-3">E-mail</th>
              <th className="px-4 py-3">Papel Atual</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Alterar Papel</th>
              <th className="px-4 py-3 text-right">Ação</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
            {filteredUsers.length > 0 ? (
              filteredUsers.map((user) => (
                <tr key={user.uid} className="hover:bg-slate-50/80 transition-colors">
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-xs border border-slate-200">
                        {user.name.charAt(0)}
                      </div>
                      <span className="font-semibold text-slate-900">{user.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-slate-500">{user.email}</td>
                  <td className="px-4 py-3.5">
                    {user.role === 'admin' && <Badge variant="rose">{ROLE_LABELS[roleOptionOf(user)]}</Badge>}
                    {user.role === 'teacher' && <Badge variant="emerald">Professor</Badge>}
                    {user.role === 'student' && <Badge variant="blue">Aluno</Badge>}
                  </td>
                  <td className="px-4 py-3.5">
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                        user.status === 'active' ? 'text-emerald-600' : 'text-slate-400'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          user.status === 'active' ? 'bg-emerald-500' : 'bg-slate-300'
                        }`}
                      />
                      {user.status === 'active' ? 'Ativo' : 'Inativo / Suspenso'}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <select
                      value={roleOptionOf(user)}
                      onChange={(e) => handleRoleChange(user.uid, e.target.value as RoleOption)}
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    >
                      {Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <div className="flex items-center justify-end gap-3">
                      {user.status === 'active' ? (
                        <button
                          onClick={() => handleStatusChange(user.uid, 'suspended')}
                          className="text-slate-400 hover:text-rose-600 text-xs transition-colors"
                          title="Suspender acesso"
                        >
                          Suspender
                        </button>
                      ) : (
                        <button
                          onClick={() => handleStatusChange(user.uid, 'active')}
                          className="text-emerald-600 hover:text-emerald-700 font-semibold text-xs transition-colors"
                        >
                          Ativar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setUserToReset(user)}
                        className="inline-flex items-center gap-1 text-rose-500 hover:text-rose-700 text-xs transition-colors"
                        title="Apagar os dados do perfil sem excluir a conta"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Resetar perfil
                      </button>
                      {user.uid !== currentUser?.uid && (
                        <button
                          type="button"
                          onClick={() => { setDeleteConfirmation(''); setUserToDelete(user); }}
                          className="inline-flex items-center gap-1 text-rose-600 hover:text-rose-800 text-xs font-semibold transition-colors"
                          title="Excluir a conta e todos os dados"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Excluir
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400 text-xs">
                  {loading ? 'Carregando usuários...' : 'Nenhum usuário localizado.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-bold text-slate-900">Convites pendentes</h2>
          <p className="mt-1 text-xs text-slate-500">
            O acesso será ativado quando a pessoa entrar com a própria conta Google.
          </p>
        </div>
        {invitations.length ? (
          <ul className="divide-y divide-slate-100">
            {invitations.map((invitation) => (
              <li key={invitation.email} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="text-xs font-semibold text-slate-900">{invitation.name}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">{invitation.email}</p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge variant={invitation.role === 'teacher' ? 'emerald' : 'blue'}>
                    {invitation.role === 'teacher' ? 'Professor' : 'Aluno'}
                  </Badge>
                  <Badge variant="amber">Aguardando primeiro acesso</Badge>
                  <button
                    type="button"
                    onClick={() => handleCancelInvitation(invitation.email)}
                    className="text-xs font-medium text-slate-500 transition-colors hover:text-rose-600"
                  >
                    Cancelar convite
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-5 text-xs text-slate-400">
            {loading ? 'Carregando convites...' : 'Nenhum convite pendente.'}
          </p>
        )}
      </section>

      <Modal
        isOpen={Boolean(userToReset)}
        onClose={() => !isResetting && setUserToReset(null)}
        title="Resetar conteúdo do perfil?"
        description="A conta e o histórico de auditoria serão preservados."
      >
        <p className="text-sm text-slate-600">
          Esta ação apaga os dados acadêmicos, vínculos, avaliações, reservas, notificações e integrações de{' '}
          <strong>{userToReset?.name}</strong>. Para professores, também remove cursos e materiais criados por esse perfil.
          Anotações salvas no navegador serão limpas quando a pessoa abrir o caderno novamente. Esta operação não pode ser desfeita.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={() => setUserToReset(null)} disabled={isResetting}>
            Cancelar
          </Button>
          <Button
            variant="destructive"
            type="button"
            onClick={handleResetUserProfile}
            isLoading={isResetting}
          >
            Confirmar reset
          </Button>
        </div>
      </Modal>

      <Modal
        isOpen={Boolean(userToDelete)}
        onClose={() => !isDeleting && setUserToDelete(null)}
        title="Excluir usuário definitivamente?"
        description="Esta operação não pode ser desfeita."
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            A conta de <strong>{userToDelete?.name || userToDelete?.email}</strong>, o login e todos os dados serão apagados.
            {userToDelete?.role !== 'student' && ' Isso inclui cursos, aulas, atividades e agenda. Os alunos ficarão sem professor.'}
            {' '}Aulas futuras serão canceladas.
          </p>
          <Input label="Digite EXCLUIR para confirmar" value={deleteConfirmation}
            onChange={(event) => setDeleteConfirmation(event.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={() => setUserToDelete(null)} disabled={isDeleting}>Cancelar</Button>
            <Button variant="destructive" type="button" onClick={handleDeleteUser} isLoading={isDeleting}
              disabled={deleteConfirmation.trim().toUpperCase() !== 'EXCLUIR'}>Excluir usuário</Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Create invitation */}
      <Modal
        isOpen={isCreateInvitationOpen}
        onClose={() => setIsCreateInvitationOpen(false)}
        title="Convidar usuário"
        description="O convidado deve entrar com uma conta Google que use o mesmo e-mail informado."
      >
        <form onSubmit={handleCreateTeacher} className="space-y-4">
          <Input
            label="Nome completo"
            placeholder="Ex.: Elena Rostova"
            value={inviteName}
            onChange={(e) => setInviteName(e.target.value)}
            required
          />
          <Input
            label="E-mail da conta Google"
            type="email"
            placeholder="Ex.: elena@escola.com"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            required
          />
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Perfil de acesso</label>
            <select
              value={inviteRole}
              onChange={(event) => setInviteRole(event.target.value as 'teacher' | 'student')}
              className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
            >
              <option value="teacher">Professor</option>
              <option value="student">Aluno</option>
            </select>
          </div>
          {inviteRole === 'teacher' && (
            <Input
              label="Especialidades pedagógicas (separadas por vírgula)"
              placeholder="Ex.: TOEFL, Conversação, Business English"
              value={specialties}
              onChange={(e) => setSpecialties(e.target.value)}
            />
          )}

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="ghost" type="button" onClick={() => setIsCreateInvitationOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              Criar convite
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
