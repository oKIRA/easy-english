import React, { useState } from 'react';
import { Palette } from 'lucide-react';
import { errorText } from '../../services/schedulingService';
import { DashboardAppearance } from '../../shared/types';
import { Button } from '../../shared/design-system/Button';
import { useToast } from '../../shared/design-system/Toast';

export const COLORS: Record<string, { label: string; cover: string; accent: string }> = {
  blue: { label: 'Azul', cover: '#DBEAFE', accent: '#2563EB' },
  green: { label: 'Verde', cover: '#D1FAE5', accent: '#059669' },
  yellow: { label: 'Amarelo', cover: '#FEF3C7', accent: '#D97706' },
  orange: { label: 'Laranja', cover: '#FFEDD5', accent: '#EA580C' },
  red: { label: 'Vermelho', cover: '#FEE2E2', accent: '#DC2626' },
  pink: { label: 'Rosa', cover: '#FCE7F3', accent: '#DB2777' },
  purple: { label: 'Roxo', cover: '#EDE9FE', accent: '#7C3AED' },
  gray: { label: 'Cinza', cover: '#E2E8F0', accent: '#475569' },
};
const EMOJIS = ['📚', '🚀', '🎯', '⭐', '🔥', '💡', '🏆', '🧠', '✏️', '🎧', '🗣️', '🌎', '✈️', '🗽', '🎸', '🎮',
  '⚽', '🏀', '🎨', '📷', '☕', '🍕', '🌻', '🌈', '🌙', '🐶', '🐱', '🦊', '🐼', '🦋', '💜', '😎'];

const DEFAULT_ACCENT = '#10B981';
export const accentOf = (appearance: DashboardAppearance) => COLORS[appearance.color || '']?.accent || DEFAULT_ACCENT;

/** Capa colorida e emoji no topo do dashboard. */
export const DashboardCover: React.FC<{ appearance: DashboardAppearance }> = ({ appearance }) => {
  const cover = COLORS[appearance.color || '']?.cover;
  if (!cover && !appearance.emoji) return null;
  return (
    <>
      {cover && <div className="-mx-5 -mt-5 h-24 rounded-t-2xl md:-mx-6 md:-mt-6" style={{ backgroundColor: cover }} />}
      {appearance.emoji && (
        <div className={`relative mb-2 w-fit text-5xl leading-none ${cover ? '-mt-7' : ''}`} aria-hidden="true">{appearance.emoji}</div>
      )}
      {cover && !appearance.emoji && <div className="h-4" />}
    </>
  );
};

export const AppearancePicker: React.FC<{
  appearance: DashboardAppearance;
  onChange: (appearance: DashboardAppearance) => Promise<void>;
}> = ({ appearance, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const { error } = useToast();
  const change = (next: DashboardAppearance) => {
    onChange({ ...appearance, ...next })
      .catch((saveError) => error('Não foi possível salvar a personalização', errorText(saveError)));
  };
  const ring = (active: boolean) => (active ? 'ring-2 ring-slate-900 ring-offset-2' : 'hover:ring-2 hover:ring-slate-300');

  return (
    <div className="mt-4 border-t border-slate-100 pt-3">
      <Button size="sm" variant="ghost" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}
        leftIcon={<Palette className="h-3.5 w-3.5" />}>
        {isOpen ? 'Fechar personalização' : 'Personalizar'}
      </Button>
      {isOpen && (
        <div className="mt-3 space-y-4">
          <div>
            <p className="mb-2 text-xs font-semibold text-slate-700">Cor</p>
            <div className="flex flex-wrap items-center gap-3">
              {Object.entries(COLORS).map(([id, { label, accent }]) => (
                <button key={id} type="button" aria-label={label} title={label} aria-pressed={appearance.color === id}
                  onClick={() => change({ color: id })} style={{ backgroundColor: accent }}
                  className={`h-7 w-7 rounded-full ${ring(appearance.color === id)}`} />
              ))}
              <Button size="sm" variant="ghost" disabled={!appearance.color} onClick={() => change({ color: '' })}>Sem cor</Button>
            </div>
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold text-slate-700">Emoji</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {EMOJIS.map((emoji) => (
                <button key={emoji} type="button" aria-label={`Usar ${emoji}`} aria-pressed={appearance.emoji === emoji}
                  onClick={() => change({ emoji })}
                  className={`h-9 w-9 rounded-lg text-xl ${appearance.emoji === emoji ? 'bg-slate-200' : 'hover:bg-slate-100'}`}>{emoji}</button>
              ))}
              <Button size="sm" variant="ghost" disabled={!appearance.emoji} onClick={() => change({ emoji: '' })}>Sem emoji</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
