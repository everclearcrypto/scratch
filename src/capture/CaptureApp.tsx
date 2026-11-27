import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import { Maximize2, X } from 'lucide-react';
import { richExtensions } from '../editor/extensions';
import { droppedFiles, insertFiles, stripRemoteImages } from '../editor/images';
import { toSave } from '../persist/autosave';
import { backend } from '../persist/backend';
import { initSettings, useSettings } from '../state/settings';
import { newId } from '../lib/notes';
import type { Note } from '../types';
import { Logo } from '../components/Logo';
import { isTauri } from '../lib/platform';

// The quick-capture window: a tiny always-on-top editor summoned by the global
// shortcut. Each capture becomes a normal scratchpad (saved as you type) that
// opens as a tab in the main window when you're done.

const SAVE_DELAY = 400;

async function invoke(cmd: string, args?: Record<string, unknown>) {
  const core = await import('@tauri-apps/api/core');
  return core.invoke(cmd, args);
}

function freshNote(): Note {
  const now = Date.now();
  return {
    id: newId(),
    title: null,
    untitledNumber: 1,
    format: 'rich',
    rich: { type: 'doc', content: [{ type: 'paragraph' }] },
    plain: '',
    status: 'scratch',
    tags: [],
    pinned: false,
    color: null,
    createdAt: now,
    updatedAt: now,
    openedAt: now,
    trashedAt: null,
    prevStatus: null,
    loaded: true,
  };
}

export function CaptureApp() {
  const note = useRef<Note>(freshNote());
  const stored = useRef(false); // a database row exists for this capture
  const timer = useRef<number | undefined>(undefined);
  const [status, setStatus] = useState<'empty' | 'saving' | 'saved' | 'error'>('empty');
  const shortcut = useSettings((s) => s.captureShortcut);
  const extensions = useMemo(() => richExtensions(), []);

  const editor = useEditor({
    extensions,
    content: note.current.rich,
    autofocus: 'end',
    editorProps: {
      attributes: { class: 'prose', spellcheck: 'true' },
      transformPastedHTML: stripRemoteImages,
      handlePaste: (view, event) => {
        const files = droppedFiles(event.clipboardData?.files);
        if (!files.length) return false;
        event.preventDefault();
        void insertFiles(view, files);
        return true;
      },
      handleDrop: (view, event, _s, moved) => {
        const files = droppedFiles(event.dataTransfer?.files);
        if (moved || !files.length) return false;
        event.preventDefault();
        void insertFiles(view, files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
        return true;
      },
    },
    onUpdate: () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void save(), SAVE_DELAY);
    },
  });

  /** Write the capture to the database (or remove it again if it was emptied). */
  const save = useCallback(async () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    if (!editor) return;
    const text = editor.getText({ blockSeparator: '\n' });
    const empty = !text.trim() && !JSON.stringify(editor.getJSON()).includes('"type":"image"') && !JSON.stringify(editor.getJSON()).includes('fileAttachment');
    try {
      if (empty) {
        if (stored.current) await backend.deleteNotes([note.current.id]);
        stored.current = false;
        setStatus('empty');
        return;
      }
      setStatus('saving');
      note.current = { ...note.current, rich: editor.getJSON(), plain: text, updatedAt: Date.now() };
      await backend.saveNotes([toSave(note.current)]);
      stored.current = true;
      setStatus('saved');
    } catch {
      setStatus('error');
    }
  }, [editor]);

  /** Save, hand the note to the main window, reset for next time, hide. */
  const finish = useCallback(
    async (expand: boolean) => {
      await save();
      if (stored.current) {
        const { emitTo } = await import('@tauri-apps/api/event');
        await emitTo('main', 'capture-saved', { id: note.current.id, expand });
      }
      if (expand) await invoke('show_main_window');
      note.current = freshNote();
      stored.current = false;
      setStatus('empty');
      editor?.commands.clearContent();
      await invoke('hide_capture');
    },
    [editor, save],
  );

  useEffect(() => {
    let off: (() => void)[] = [];
    if (!isTauri) return; // browser preview: no app events
    void (async () => {
      const { listen } = await import('@tauri-apps/api/event');
      off = await Promise.all([
        listen('capture-open', () => requestAnimationFrame(() => editor?.commands.focus('end'))),
        listen('capture-close', () => void finish(false)),
        listen('settings-changed', () => void initSettings()),
        listen('app-quit', () => void save()),
        listen('flush-now', () => void save()), // an update is about to install
      ]);
    })();
    return () => off.forEach((f) => f());
  }, [editor, finish, save]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void finish(false);
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void finish(true);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [finish]);

  return (
    <div className="capture">
      <header className="capture-head" data-tauri-drag-region>
        <Logo size={16} />
        <span className="capture-title" data-tauri-drag-region>
          Quick capture
        </span>
        <span className="grow" data-tauri-drag-region />
        <button className="icon-btn small" title="Open in Scratch (Ctrl+Enter)" onClick={() => void finish(true)}>
          <Maximize2 size={14} />
        </button>
        <button className="icon-btn small" title="Save & close (Esc)" onClick={() => void finish(false)}>
          <X size={15} />
        </button>
      </header>
      <div className="capture-body" onClick={() => editor?.commands.focus()}>
        <EditorContent editor={editor} className="pane-inner" />
      </div>
      <footer className="capture-foot">
        <span className={`cf-status s-${status}`}>
          {status === 'empty' ? 'Type or paste anything' : status === 'saving' ? 'Saving…' : status === 'error' ? 'Save failed' : 'Saved'}
        </span>
        <span className="grow" />
        <kbd>Esc</kbd> save &amp; close
        <kbd>Ctrl Enter</kbd> open in Scratch
        <span className="cf-shortcut" title="Global shortcut">
          {shortcut}
        </span>
      </footer>
    </div>
  );
}
