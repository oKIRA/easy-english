import React, { useState } from 'react';
import { deleteContent, OwnContent } from '../../services/contentService';
import { errorText } from '../../services/schedulingService';
import { Button } from '../../shared/design-system/Button';
import { Modal } from '../../shared/design-system/Modal';
import { useToast } from '../../shared/design-system/Toast';

export interface DeleteTarget {
  collection: OwnContent;
  id: string;
  name: string;
  /** O que some junto, para o professor saber antes de confirmar. */
  consequence: string;
}

export const ConfirmDelete: React.FC<{
  target: DeleteTarget | null;
  onClose: () => void;
  onDeleted: (target: DeleteTarget) => void;
}> = ({ target, onClose, onDeleted }) => {
  const [isDeleting, setIsDeleting] = useState(false);
  const { success, error } = useToast();

  const confirm = async () => {
    if (!target) return;
    try {
      setIsDeleting(true);
      await deleteContent({ collection: target.collection, id: target.id });
      onDeleted(target);
      onClose();
      success('Excluído', target.name);
    } catch (deleteError) {
      error('Não foi possível excluir', errorText(deleteError));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <Modal isOpen={Boolean(target)} onClose={onClose} title={`Excluir "${target?.name || ''}"?`} maxWidth="md">
      <p className="text-xs leading-relaxed text-slate-600">{target?.consequence} Não dá para desfazer.</p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose} disabled={isDeleting}>Cancelar</Button>
        <Button variant="destructive" onClick={confirm} isLoading={isDeleting}>Excluir</Button>
      </div>
    </Modal>
  );
};
