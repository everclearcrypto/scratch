import { useEffect, useRef } from 'react';
import { useStore } from '../state/store';
import { displayTitle } from '../lib/notes';

/** Inline title editor. Empty input reverts to the automatic title. */
export function RenameInput({ id, className }: { id: string; className?: string }) {
  const note = useStore((s) => s.notes[id]);
  const rename = useStore((s) => s.rename);
  const setRenaming = useStore((s) => s.setRenaming);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  if (!note) return null;
  const commit = (value: string) => {
    if (done.current) return;
    done.current = true;
    rename(id, value);
  };

  return (
    <input
      ref={ref}
      className={`rename-input ${className ?? ''}`}
      defaultValue={note.title ?? displayTitle(note)}
      placeholder="Automatic title"
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') commit(e.currentTarget.value);
        if (e.key === 'Escape') {
          done.current = true;
          setRenaming(null);
        }
      }}
      onBlur={(e) => commit(e.currentTarget.value)}
    />
  );
}
