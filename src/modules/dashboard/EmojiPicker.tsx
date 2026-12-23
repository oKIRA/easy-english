import React, { useEffect, useMemo, useState } from 'react';
import { Input } from '../../shared/design-system/Input';

type EmojiGroup = { title: string; emojis: string[][] };

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Emoji digitado ou colado pela pessoa (com tom de pele, por exemplo). */
const typedEmoji = (text: string) => {
  const [first] = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }).segment(text.trim());
  return first && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(first.segment) ? first.segment : '';
};

export const EmojiPicker: React.FC<{ selected?: string; onPick: (emoji: string) => void }> = ({ selected, onPick }) => {
  const [groups, setGroups] = useState<EmojiGroup[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    // A lista é grande: só baixa quando a pessoa abre a personalização.
    import('./emojis.json').then((module) => setGroups(module.default)).catch(() => setLoadFailed(true));
  }, []);

  const typed = typedEmoji(search);
  const shown = useMemo(() => {
    const words = plain(search).split(/\s+/).filter(Boolean);
    if (!words.length) return groups || [];
    return (groups || []).map((group) => ({
      ...group,
      emojis: group.emojis.filter(([, label, tags]) => {
        const text = plain(`${label} ${tags}`);
        return words.every((word) => text.includes(word));
      }),
    })).filter((group) => group.emojis.length);
  }, [groups, search]);

  const button = (emoji: string, label: string) => (
    <button key={emoji} type="button" title={label} aria-label={`Usar ${label}`} aria-pressed={selected === emoji}
      onClick={() => onPick(emoji)}
      className={`h-9 w-9 rounded-lg text-xl ${selected === emoji ? 'bg-slate-200' : 'hover:bg-slate-100'}`}>{emoji}</button>
  );

  return (
    <div className="space-y-2">
      <Input aria-label="Buscar emoji" placeholder="Busque (ex.: livro, gato) ou cole qualquer emoji" value={search}
        onChange={(event) => setSearch(event.target.value)} />
      <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 p-2">
        {typed ? button(typed, typed) : shown.map((group) => (
          <section key={group.title}>
            <h4 className="px-1 py-1.5 text-[11px] font-semibold text-slate-500">{group.title}</h4>
            <div className="flex flex-wrap">{group.emojis.map(([emoji, label]) => button(emoji, label))}</div>
          </section>
        ))}
        {!typed && !shown.length && (
          <p className="py-6 text-center text-xs text-slate-500">
            {loadFailed ? 'Não foi possível carregar a lista. Cole um emoji no campo acima.' : groups ? 'Nenhum emoji encontrado.' : 'Carregando emojis...'}
          </p>
        )}
      </div>
    </div>
  );
};
