import { useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useStore, cleanTags } from '../state/store';

/** Known tags, most used first. */
export function useAllTags(): string[] {
  const notes = useStore((s) => s.notes);
  const colors = useStore((s) => s.tagColors);
  return useMemo(() => {
    const count = new Map<string, number>();
    for (const n of Object.values(notes)) {
      if (n.status === 'trashed') continue;
      for (const t of n.tags) count.set(t, (count.get(t) ?? 0) + 1);
    }
    for (const t of Object.keys(colors)) if (!count.has(t)) count.set(t, 0);
    return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  }, [notes, colors]);
}

export function TagChip({ name, onRemove, onClick }: { name: string; onRemove?: () => void; onClick?: () => void }) {
  const color = useStore((s) => s.tagColors[name]);
  return (
    <span className={`tag-chip${onClick ? ' clickable' : ''}`} style={color ? ({ '--tc': `var(--tab-${color})` } as React.CSSProperties) : undefined} onClick={onClick}>
      <i className="tag-dot" />
      {name}
      {onRemove && (
        <button
          aria-label={`Remove ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <X size={11} strokeWidth={2.5} />
        </button>
      )}
    </span>
  );
}

/** Chips + text field with autocomplete. Enter or comma adds a tag. */
export function TagInput({ value, onChange, autoFocus, onDraftChange }: {
  value: string[];
  onChange: (tags: string[]) => void;
  autoFocus?: boolean;
  onDraftChange?: (draft: string) => void;
}) {
  const all = useAllTags();
  const [text, setText] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const lower = new Set(value.map((t) => t.toLowerCase()));
  const q = text.trim().toLowerCase();
  const suggestions = all.filter((t) => !lower.has(t.toLowerCase()) && (!q || t.toLowerCase().includes(q))).slice(0, 8);
  const exact = all.some((t) => t.toLowerCase() === q);

  const updateDraft = (draft: string) => {
    setText(draft);
    onDraftChange?.(draft);
    setSel(0);
  };
  const add = (tags: string[]) => {
    // Reuse the existing spelling of known tags.
    const names = cleanTags(tags).map((tag) => all.find((x) => x.toLowerCase() === tag.toLowerCase()) ?? tag);
    if (names.length) onChange(cleanTags([...value, ...names]));
    updateDraft('');
  };

  return (
    <div className="tag-input" onClick={() => input.current?.focus()}>
      {value.map((t) => (
        <TagChip key={t} name={t} onRemove={() => onChange(value.filter((x) => x !== t))} />
      ))}
      <input
        ref={input}
        autoFocus={autoFocus}
        value={text}
        placeholder={value.length ? '' : 'Add tags…'}
        onChange={(e) => {
          const parts = e.target.value.split(',');
          const draft = parts.pop() ?? '';
          if (parts.length) add(parts);
          updateDraft(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (text.trim() || suggestions.length)) {
            e.preventDefault();
            e.stopPropagation();
            add([q && !suggestions[sel]?.toLowerCase().startsWith(q) ? text : (suggestions[sel] ?? text)]);
          } else if (e.key === 'Backspace' && !text && value.length) {
            onChange(value.slice(0, -1));
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSel((i) => Math.min(suggestions.length - 1, i + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSel((i) => Math.max(0, i - 1));
          }
        }}
      />
      {(text || document.activeElement === input.current) && (suggestions.length > 0 || (q && !exact)) && (
        <div className="tag-suggest">
          {suggestions.map((t, i) => (
            <button key={t} className={i === sel ? 'sel' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => add([t])}>
              <TagChip name={t} />
            </button>
          ))}
          {q && !exact && (
            <button className="create" onMouseDown={(e) => e.preventDefault()} onClick={() => add([text])}>
              Create “{text.trim()}”
            </button>
          )}
        </div>
      )}
    </div>
  );
}
