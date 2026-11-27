import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search } from 'lucide-react';
import { useStore } from '../state/store';
import { displayTitle, haystack } from '../lib/notes';
import { NoteIcon } from './NoteIcon';
import { useUi } from './uiStore';

/** Ctrl+P: jump to any open or recently closed note by title or text. */
export function QuickSwitcher() {
  const open = useStore((s) => s.switcherOpen);
  const notes = useStore((s) => s.notes);
  const openIds = useStore((s) => s.openIds);
  const { setSwitcher, activate } = useStore.getState();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQ('');
      setSel(0);
      requestAnimationFrame(() => input.current?.focus());
    }
  }, [open]);

  const results = useMemo(() => {
    const openSet = new Set(openIds);
    const ids = [...openIds, ...Object.keys(notes).filter((id) => !openSet.has(id) && notes[id].status !== 'trashed')];
    const needle = q.trim().toLowerCase();
    return ids
      .map((id) => notes[id])
      .filter(Boolean)
      .filter((n) => !needle || haystack(n).includes(needle)) // cheap pre-filter (cached text)
      .map((n) => {
        const title = displayTitle(n);
        if (!needle) return { n, title, snippet: '', score: 0 };
        const t = title.toLowerCase().indexOf(needle);
        const b = t >= 0 ? -1 : n.plain.toLowerCase().indexOf(needle);
        if (t < 0 && b < 0) return null;
        const snippet = b >= 0 && t < 0 ? n.plain.slice(Math.max(0, b - 30), b + needle.length + 50).replace(/\n+/g, ' · ').replace(/\s+/g, ' ') : '';
        return { n, title, snippet, score: t >= 0 ? (t === 0 ? 0 : 1) : 2 };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => a.score - b.score)
      .slice(0, 12);
  }, [q, notes, openIds]);

  if (!open) return null;
  const choose = (id: string) => {
    activate(id);
    setSwitcher(false);
    useUi.getState().setView(null);
  };

  return (
    <div className="overlay" onMouseDown={() => setSwitcher(false)}>
      <div className="switcher" onMouseDown={(e) => e.stopPropagation()}>
        <div className="switcher-input">
          <Search size={16} />
          <input
            ref={input}
            value={q}
            placeholder="Jump to a note…"
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setSwitcher(false);
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSel((i) => Math.min(results.length - 1, i + 1));
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSel((i) => Math.max(0, i - 1));
              }
              if (e.key === 'Enter' && results[sel]) choose(results[sel].n.id);
            }}
          />
        </div>
        <div className="switcher-list">
          {results.map((r, i) => (
            <button
              key={r.n.id}
              className={`switcher-row${i === sel ? ' sel' : ''}`}
              onMouseEnter={() => setSel(i)}
              onClick={() => choose(r.n.id)}
            >
              <NoteIcon note={r.n} />
              <span className="sw-main">
                <span className="sw-title">{r.title}</span>
                {r.snippet && <span className="sw-snippet">…{r.snippet}…</span>}
              </span>
              {!openIds.includes(r.n.id) && <span className="sw-tag">closed</span>}
              {i === sel && <CornerDownLeft size={13} className="sw-enter" />}
            </button>
          ))}
          {results.length === 0 && <div className="switcher-empty">No matching notes</div>}
        </div>
      </div>
    </div>
  );
}
