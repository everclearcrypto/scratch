import { useEffect, useMemo } from 'react';
import { Check, GitCompare, Undo2, X } from 'lucide-react';
import { useStore } from '../state/store';
import { useEditors } from '../editor/editorRegistry';
import { ensureLoaded } from '../persist/boot';
import { flushAll } from '../persist/autosave';
import { displayTitle } from '../lib/notes';
import { diffLines, diffStats } from '../lib/diff';
import type { Note } from '../types';
import { useUi } from './uiStore';

/** Put the copy's text into the original note, then trash the copy. */
async function useThisVersion(copy: Note) {
  const s = useStore.getState();
  const originalId = copy.conflictOf!;
  await ensureLoaded(originalId);
  await ensureLoaded(copy.id);
  await flushAll();
  const fresh = useStore.getState().notes[copy.id];
  const live = useEditors.getState().map[originalId];
  if (live && !live.isDestroyed && fresh.format === 'rich' && fresh.rich && useStore.getState().notes[originalId]?.format === 'rich') {
    live.commands.setContent(fresh.rich, { emitUpdate: true }); // Ctrl+Z in the original undoes it
  } else {
    s.replaceContent(originalId, fresh.format, fresh.format === 'rich' ? JSON.stringify(fresh.rich) : fresh.plain, fresh.plain);
  }
  s.trash([copy.id]);
  s.activate(originalId);
  s.showToast('Used this version. The other text is in the note’s version history.');
}

function keepOriginal(copy: Note) {
  const s = useStore.getState();
  s.trash([copy.id]);
  if (copy.conflictOf && s.notes[copy.conflictOf]) s.activate(copy.conflictOf);
}

export function ConflictBanner({ note }: { note: Note }) {
  const original = useStore((s) => (note.conflictOf ? s.notes[note.conflictOf] : undefined));
  if (!note.conflictOf || note.status === 'trashed') return null;
  return (
    <div className="conflict-bar">
      <GitCompare size={16} />
      <span className="conflict-text">
        {original ? (
          <>
            Edited on two PCs at once. This copy is the version from <b>{note.conflictDevice ?? 'another PC'}</b>; “{displayTitle(original)}” has the other.
          </>
        ) : (
          <>This is a conflict copy from {note.conflictDevice ?? 'another PC'}; the original note no longer exists.</>
        )}
      </span>
      {original && (
        <>
          <button className="btn small" onClick={() => useUi.getState().setCompare(note.id)}>
            <GitCompare size={14} /> Compare
          </button>
          <button className="btn small" onClick={() => void useThisVersion(note)}>
            <Check size={14} /> Use this version
          </button>
          <button className="btn small ghost" onClick={() => keepOriginal(note)}>
            <Undo2 size={14} /> Keep original
          </button>
        </>
      )}
    </div>
  );
}

export function CompareDialog() {
  const id = useUi((s) => s.compareId);
  const copy = useStore((s) => (id ? s.notes[id] : undefined));
  const original = useStore((s) => (copy?.conflictOf ? s.notes[copy.conflictOf] : undefined));
  const close = () => useUi.getState().setCompare(null);
  useEffect(() => {
    if (copy?.conflictOf) void ensureLoaded(copy.conflictOf);
  }, [copy?.conflictOf]);
  const diff = useMemo(() => (copy && original ? diffLines(original.plain, copy.plain) : null), [copy, original]);
  if (!id || !copy || !original) return null;
  const stats = diff ? diffStats(diff) : null;
  return (
    <div className="overlay" onMouseDown={close} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="modal wide history" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Compare versions">
        <div className="drawer-head">
          <h2>
            <GitCompare size={17} className="head-icon" />
            Compare <span className="head-sub">· “{displayTitle(original)}”</span>
          </h2>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="history-toolbar">
          <span className="diff-stats">
            <b className="del">−</b> only in the current note · <b className="add">+</b> only in the copy from {copy.conflictDevice ?? 'the other PC'}
            {stats && ` (${stats.removed} / ${stats.added} lines)`}
          </span>
        </div>
        <div className="history-content">
          {diff ? (
            <div className="diff">
              {diff.map((l, i) => (
                <div key={i} className={`dl ${l.kind}`}>
                  <span className="dl-sign">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                  <span>{l.text || ' '}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="setting-hint">These notes are too long to compare line by line.</p>
          )}
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={() => { keepOriginal(copy); close(); }}>
            <Undo2 size={15} /> Keep current note
          </button>
          <span className="grow" />
          <button className="btn primary" onClick={() => { void useThisVersion(copy); close(); }}>
            <Check size={15} /> Use the copy’s version
          </button>
        </div>
      </div>
    </div>
  );
}
