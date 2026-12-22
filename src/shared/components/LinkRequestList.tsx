import React, { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../infrastructure/firebase/firebase';
import { useAuth } from '../../modules/auth/AuthContext';
import { LinkRequest, respondLinkRequest } from '../../services/linkService';
import { errorText } from '../../services/schedulingService';
import { Badge } from '../design-system/Badge';
import { Button } from '../design-system/Button';
import { Card, CardHeader } from '../design-system/Card';
import { useToast } from '../design-system/Toast';

const DONE = { accept: 'Vínculo confirmado', decline: 'Pedido recusado', cancel: 'Pedido cancelado' };

/** Pedidos de vínculo pendentes que o usuário atual pode ver (o administrador vê todos). */
export function usePendingLinkRequests(): LinkRequest[] {
  const { currentUser, activeRole } = useAuth();
  const [requests, setRequests] = useState<LinkRequest[]>([]);
  const uid = currentUser?.uid;
  const email = currentUser?.email;
  useEffect(() => {
    if (!uid || !email) return undefined;
    const pending = where('status', '==', 'pending');
    const requestsRef = collection(db, 'linkRequests');
    const source = activeRole === 'admin' ? query(requestsRef, pending)
      : activeRole === 'teacher' ? query(requestsRef, where('teacherId', '==', uid), pending)
        : query(requestsRef, where('studentEmail', '==', email), pending);
    return onSnapshot(source,
      (snapshot) => setRequests(snapshot.docs.map((item) => ({ ...item.data(), id: item.id } as LinkRequest))
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))),
      (error) => console.error('Failed to load link requests:', error));
  }, [uid, email, activeRole]);
  return requests;
}

export const LinkRequestList: React.FC<{ requests: LinkRequest[]; onAccepted: () => void }> = ({ requests, onAccepted }) => {
  const { currentUser, activeRole } = useAuth();
  const [busyId, setBusyId] = useState('');
  const { success, error } = useToast();
  if (!requests.length) return null;

  const respond = async (request: LinkRequest, action: 'accept' | 'decline' | 'cancel') => {
    try {
      setBusyId(request.id);
      await respondLinkRequest({ requestId: request.id, action });
      success(DONE[action]);
      if (action === 'accept') onAccepted();
    } catch (respondError) {
      error('Não foi possível responder ao pedido', errorText(respondError));
    } finally {
      setBusyId('');
    }
  };

  return (
    <Card>
      <CardHeader title="Pedidos pendentes" subtitle="O vínculo só começa quando os dois lados concordam" />
      <ul className="divide-y divide-slate-100">
        {requests.map((request) => {
          const mySide = request.teacherId === currentUser?.uid ? 'teacher' : activeRole === 'student' ? 'student' : null;
          const sentByMe = mySide === request.initiatedBy;
          const student = request.studentName || request.studentEmail;
          const title = mySide === 'student' ? request.teacherName : mySide === 'teacher' ? student
            : `${student} e ${request.teacherName}`;
          return (
            <li key={request.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900">{title}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {request.initiatedBy === 'student' ? 'Pedido do aluno' : 'Convite do professor'}
                  {mySide !== 'student' && ` · ${request.studentEmail}`}
                </p>
                {request.message && <p className="mt-1 text-xs italic text-slate-600">“{request.message}”</p>}
              </div>
              <div className="flex items-center gap-2">
                {sentByMe ? (
                  <>
                    <Badge variant="amber" size="sm">Aguardando resposta</Badge>
                    <Button size="sm" variant="ghost" disabled={busyId === request.id}
                      onClick={() => void respond(request, 'cancel')}>Cancelar</Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" disabled={busyId === request.id} onClick={() => void respond(request, 'accept')}>Aceitar</Button>
                    <Button size="sm" variant="outline" disabled={busyId === request.id}
                      onClick={() => void respond(request, 'decline')}>Recusar</Button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
};
