import { useEffect, useState } from 'react';
import { BookMarked, X } from 'lucide-react';
import { useStore } from '../state/store';
import { displayTitle, firstLine } from '../lib/notes';
import { TagInput } from './TagInput';
import { useUi } from './uiStore';

/** Ctrl+S: name it, tag it, keep it. Also used to edit a library note's title and tags. */
export function SaveDialog() {
  const id = useUi((s) => s.saveDialogId);
  const close = () => useUi.getState().setSaveDialog(null);
  const note = useStore((s) => (id ? s.notes[id] : undefined));
  const saveToLibrary = useStore((s) => s.saveToLibrary);
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState<string[]>([]);

  useEffect(() => {
    if (!note) return;
    setTitle(note.title ?? firstLine(note.plain));
    setTags(note.tags);
  }, [id]); // only when the dialog opens for a note, not on every edit

  if (!id || !note) return null;
  const inLibrary = note.status === 'library';
  const auto = firstLine(note.plain);
  const submit = (closeAfter: boolean) => {
    // An untouched automatic title stays automatic (it keeps following the first line).
    const t = title.trim();
    const manual = !t ? null : t === auto && note.title === null ? null : t;
    saveToLibrary(id, { title: manual, tags, close: closeAfter });
    close();
  };

  return (
    <div className="overlay" onMouseDown={close}>
      <div
        className="modal small"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Save to Library"
        onKeyDown={(e) => {
          if (e.key === 'Escape') close();
          if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && !(e.target as HTMLElement).closest('.tag-input')) submit(e.ctrlKey);
        }}
      >
        <div className="drawer-head">
          <h2>
            <BookMarked size={17} className="head-icon" />
            {inLibrary ? 'Library note' : 'Save to Library'}
          </h2>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="form">
          <label>
            <span>Title</span>
            <input value={title} autoFocus placeholder={displayTitle(note)} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            <span>Tags</span>
            <TagInput value={tags} onChange={setTags} />
          </label>
          <p className="setting-hint">
            {inLibrary
              ? 'Saved notes stay editable. Closing the tab keeps them in the Library.'
              : 'Library notes are kept for good and easy to find by tag. Nothing is required: you can save without a title or tags.'}
          </p>
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={() => submit(true)}>
            Save &amp; close
          </button>
          <button className="btn primary" onClick={() => submit(false)}>
            <BookMarked size={15} /> {inLibrary ? 'Save' : 'Save to Library'}
          </button>
        </div>
      </div>
    </div>
  );
}
