import { Check, Pencil } from 'lucide-react';
import type { Note } from '../types';
import { useStore } from '../state/store';
import { getFindTarget } from '../editor/editorRegistry';
import { TagChip, TagInput } from './TagInput';
import { useUi } from './uiStore';

/** Tags under the toolbar: chips (click to browse) or, while editing, the tag box. */
export function NoteTags({ note }: { note: Note }) {
  const editing = useUi((s) => s.tagEditId === note.id);
  const done = (refocus: boolean) => {
    useUi.getState().setTagEdit(null);
    if (refocus) requestAnimationFrame(() => getFindTarget(note.id)?.focus());
  };

  if (editing)
    return (
      <div
        className="tag-bar editing"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            done(true);
          }
        }}
        onBlur={(e) => {
          // Leaving the tag box (clicking into the note etc.) finishes editing.
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) done(false);
        }}
      >
        <TagInput value={note.tags} onChange={(tags) => useStore.getState().setTags(note.id, tags)} autoFocus />
        <button className="btn small" onClick={() => done(true)}>
          <Check size={14} /> Done
        </button>
      </div>
    );

  if (!note.tags.length) return null;
  return (
    <div className="tag-bar">
      {note.tags.map((t) => (
        <TagChip key={t} name={t} onClick={() => useUi.getState().setView('library', t)} />
      ))}
      <button className="tag-bar-edit" title="Edit tags" onClick={() => useUi.getState().setTagEdit(note.id)}>
        <Pencil size={11} /> Edit
      </button>
    </div>
  );
}
