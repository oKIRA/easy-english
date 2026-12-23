import React, { useEffect, useId, useRef, useState } from 'react';
import { LucideIcon, MoreHorizontal } from 'lucide-react';

export interface MenuAction {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  danger?: boolean;
}

const WIDTH = 224;
const ITEM_HEIGHT = 36;

/** Menu de três pontinhos. Usa popover nativo para não ser cortado por caixas com overflow. */
export const ActionMenu: React.FC<{ label: string; actions: MenuAction[]; className?: string }> = ({
  label, actions, className = '',
}) => {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ top: 0, left: 0 });

  useEffect(() => {
    // O menu fica parado na tela: ao rolar a página ele se soltaria do botão.
    const close = () => menu.current?.hidePopover?.();
    window.addEventListener('scroll', close, true);
    return () => window.removeEventListener('scroll', close, true);
  }, []);

  const place = (event: React.MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget.getBoundingClientRect();
    const height = actions.length * ITEM_HEIGHT + 10;
    setPosition({
      top: button.bottom + 4 + height > window.innerHeight ? Math.max(8, button.top - height - 4) : button.bottom + 4,
      left: Math.max(8, Math.min(button.right - WIDTH, window.innerWidth - WIDTH - 8)),
    });
  };

  if (!actions.length) return null;
  return (
    <>
      <button type="button" popoverTarget={id} onClick={place} aria-label={label} title={label}
        className={`rounded p-0.5 hover:bg-black/10 ${className}`}>
        <MoreHorizontal className="h-4 w-4" />
      </button>
      <div ref={menu} id={id} popover="auto" style={{ ...position, width: WIDTH }}
        className="fixed m-0 rounded-xl border border-slate-200 bg-white p-1 text-left shadow-lg">
        {actions.map(({ label: text, icon: Icon, onClick, danger }) => (
          <button key={text} type="button"
            onClick={() => { menu.current?.hidePopover?.(); onClick(); }}
            className={`flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-xs font-medium hover:bg-slate-100 ${
              danger ? 'text-rose-600' : 'text-slate-700'}`}>
            <Icon className="h-3.5 w-3.5 shrink-0" /> {text}
          </button>
        ))}
      </div>
    </>
  );
};
