import React, { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { inviteStudent } from '../../services/linkService';
import { errorText } from '../../services/schedulingService';
import { Button } from '../../shared/design-system/Button';
import { Input } from '../../shared/design-system/Input';
import { Modal } from '../../shared/design-system/Modal';
import { useToast } from '../../shared/design-system/Toast';

export const InviteStudentButton: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const { success, error } = useToast();

  const handleSend = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      setIsSending(true);
      const { emailSent } = await inviteStudent({ email, message });
      success('Convite criado', emailSent
        ? 'O aluno recebeu um e-mail e pode aceitar ou recusar.'
        : 'O e-mail não foi enviado. Avise o aluno para entrar com este e-mail e responder no menu Professores.');
      setIsOpen(false);
      setEmail('');
      setMessage('');
    } catch (sendError) {
      error('Não foi possível convidar', errorText(sendError));
    } finally {
      setIsSending(false);
    }
  };

  return (
    <>
      <Button size="sm" onClick={() => setIsOpen(true)} leftIcon={<UserPlus className="h-3.5 w-3.5" />}>Convidar aluno</Button>
      <Modal isOpen={isOpen} onClose={() => !isSending && setIsOpen(false)} title="Convidar aluno"
        description="O aluno passa a ser seu quando aceitar. Ele pode criar a conta depois do convite.">
        <form onSubmit={handleSend} className="space-y-4">
          <Input label="E-mail do aluno" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          <Input label="Mensagem (opcional)" value={message} maxLength={500} onChange={(event) => setMessage(event.target.value)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setIsOpen(false)} disabled={isSending}>Cancelar</Button>
            <Button type="submit" isLoading={isSending}>Enviar convite</Button>
          </div>
        </form>
      </Modal>
    </>
  );
};
