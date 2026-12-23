import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Palette } from 'lucide-react';
import { errorText } from '../../services/schedulingService';
import { DashboardImage, removeDashboardImage, uploadDashboardImage } from '../../services/storageService';
import { DashboardAppearance } from '../../shared/types';
import { Button } from '../../shared/design-system/Button';
import { useToast } from '../../shared/design-system/Toast';
import { EmojiPicker } from './EmojiPicker';

const SWATCHES: Record<string, { label: string; hex: string }> = {
  blue: { label: 'Azul', hex: '#2563EB' },
  green: { label: 'Verde', hex: '#059669' },
  yellow: { label: 'Amarelo', hex: '#FACC15' },
  orange: { label: 'Laranja', hex: '#EA580C' },
  red: { label: 'Vermelho', hex: '#DC2626' },
  pink: { label: 'Rosa', hex: '#DB2777' },
  purple: { label: 'Roxo', hex: '#7C3AED' },
  gray: { label: 'Cinza', hex: '#475569' },
};
const DEFAULT_ACCENT = '#10B981';

/** A primeira versão gravava o nome da cor; agora é sempre o código dela. */
const toHex = (color = '') => SWATCHES[color]?.hex || color;
export const accentOf = (appearance: DashboardAppearance) => toHex(appearance.accent) || toHex(appearance.color) || DEFAULT_ACCENT;

/** Capa (imagem ou cor) e ícone (imagem ou emoji) no topo do dashboard. */
export const DashboardCover: React.FC<{ appearance: DashboardAppearance }> = ({ appearance }) => {
  const { coverUrl, iconUrl, emoji } = appearance;
  const color = toHex(appearance.color);
  const hasCover = Boolean(coverUrl || color);
  const bleed = '-mx-5 -mt-5 rounded-t-2xl md:-mx-6 md:-mt-6';
  const overlap = `relative mb-2 ${hasCover ? '-mt-8' : ''}`;
  return (
    <>
      {coverUrl
        ? <div className={`${bleed} h-40 overflow-hidden`}><img src={coverUrl} alt="" className="h-full w-full object-cover" /></div>
        : color && <div className={`${bleed} h-24`} style={{ backgroundColor: color }} />}
      {iconUrl
        ? <img src={iconUrl} alt="" className={`${overlap} h-16 w-16 rounded-xl bg-white object-cover shadow-sm ring-2 ring-white`} />
        : emoji && <div className={`${overlap} w-fit text-5xl leading-none`} aria-hidden="true">{emoji}</div>}
      {hasCover && !iconUrl && !emoji && <div className="h-4" />}
    </>
  );
};

const ColorField: React.FC<{ label: string; color: string; clearLabel: string; onChange: (color: string) => void }> = ({
  label, color, clearLabel, onChange,
}) => {
  const [draft, setDraft] = useState(color);
  const save = useRef(onChange);
  save.current = onChange;
  useEffect(() => setDraft(color), [color]);
  useEffect(() => {
    if (draft === color) return undefined;
    // Ao arrastar o seletor chegam dezenas de cores por segundo: grava só quando a pessoa para.
    const timer = setTimeout(() => save.current(draft), 400);
    return () => clearTimeout(timer);
  }, [draft, color]);

  return (
    <div>
      <p className="mb-2 text-xs font-semibold text-slate-700">{label}</p>
      <div className="flex flex-wrap items-center gap-3">
        {Object.values(SWATCHES).map(({ label: name, hex }) => {
          const isActive = draft.toUpperCase() === hex;
          return (
            <button key={hex} type="button" aria-label={`${label}: ${name}`} title={name} aria-pressed={isActive}
              onClick={() => onChange(hex)} style={{ backgroundColor: hex }}
              className={`h-7 w-7 rounded-full ${isActive ? 'ring-2 ring-slate-900 ring-offset-2' : 'hover:ring-2 hover:ring-slate-300'}`} />
          );
        })}
        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 py-1 pl-1.5 pr-3 text-xs font-medium text-slate-800 hover:bg-slate-50">
          <input type="color" value={draft || '#ffffff'} onChange={(event) => setDraft(event.target.value)}
            className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0" />
          Outra cor
        </label>
        <Button size="sm" variant="ghost" disabled={!color} onClick={() => onChange('')}>{clearLabel}</Button>
      </div>
    </div>
  );
};

export const AppearancePicker: React.FC<{
  studentId: string;
  appearance: DashboardAppearance;
  /** Recebe só o que mudou. */
  onSave: (changes: DashboardAppearance) => Promise<void>;
}> = ({ studentId, appearance, onSave }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [uploading, setUploading] = useState<DashboardImage | null>(null);
  const { error } = useToast();

  const run = async (action: () => Promise<void>) => {
    try {
      await action();
    } catch (saveError) {
      error('Não foi possível salvar a personalização', errorText(saveError));
    }
  };
  const change = (changes: DashboardAppearance) => void run(() => onSave(changes));

  const sendImage = async (slot: DashboardImage, file?: File) => {
    if (!file) return;
    setUploading(slot);
    await run(async () => {
      const url = await uploadDashboardImage(studentId, slot, file);
      await onSave(slot === 'cover' ? { coverUrl: url } : { iconUrl: url });
    });
    setUploading(null);
  };
  const removeImage = (slot: DashboardImage) => void run(async () => {
    await onSave(slot === 'cover' ? { coverUrl: '' } : { iconUrl: '' });
    await removeDashboardImage(studentId, slot);
  });

  const imageControls = (slot: DashboardImage, url: string | undefined, noun: string) => (
    <div className="flex flex-wrap items-center gap-2">
      <label className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-800 focus-within:ring-2 focus-within:ring-blue-500 ${
        uploading ? 'opacity-50' : 'cursor-pointer hover:bg-slate-50'}`}>
        <ImagePlus className="h-3.5 w-3.5" />
        {uploading === slot ? 'Enviando...' : url ? 'Trocar imagem' : `Usar imagem ${noun}`}
        <input type="file" accept="image/*" className="sr-only" disabled={Boolean(uploading)}
          onChange={(event) => { void sendImage(slot, event.target.files?.[0]); event.target.value = ''; }} />
      </label>
      {url && <Button size="sm" variant="ghost" disabled={Boolean(uploading)} onClick={() => removeImage(slot)}>Remover imagem</Button>}
    </div>
  );

  return (
    <div className="mt-4 border-t border-slate-100 pt-3">
      <Button size="sm" variant="ghost" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}
        leftIcon={<Palette className="h-3.5 w-3.5" />}>
        {isOpen ? 'Fechar personalização' : 'Personalizar'}
      </Button>
      {isOpen && (
        <div className="mt-3 space-y-6">
          <section className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Capa</h3>
            {imageControls('cover', appearance.coverUrl, 'na capa')}
            {!appearance.coverUrl && (
              <ColorField label="Cor da capa" color={toHex(appearance.color)} clearLabel="Sem cor" onChange={(color) => change({ color })} />
            )}
          </section>
          <section>
            <h3 className="mb-3 text-sm font-bold text-slate-900">Detalhes</h3>
            <ColorField label="Cor da barra e das marcações" color={toHex(appearance.accent)} clearLabel="Cor padrão"
              onChange={(accent) => change({ accent })} />
          </section>
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Ícone</h3>
              {!appearance.iconUrl && appearance.emoji && (
                <Button size="sm" variant="ghost" onClick={() => change({ emoji: '' })}>Sem emoji</Button>
              )}
            </div>
            {imageControls('icon', appearance.iconUrl, 'no lugar do emoji')}
            {!appearance.iconUrl && <EmojiPicker selected={appearance.emoji} onPick={(emoji) => change({ emoji })} />}
          </section>
        </div>
      )}
    </div>
  );
};
