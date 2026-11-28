import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import type { EditorView } from '@tiptap/pm/view';
import { FolderInput, Maximize2, X } from 'lucide-react';
import { richExtensions } from '../editor/extensions';
import { droppedFiles, insertFiles, stripRemoteImages } from '../editor/images';
import { toSave } from '../persist/autosave';
import { backend } from '../persist/backend';
import { initSettings } from '../state/settings';
import { isEffectivelyEmpty, newId } from '../lib/notes';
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
  const libraryId = useRef<string | null>(null);
  const saves = useRef(Promise.resolve(true));
  const pendingFiles = useRef(new Set<Promise<void>>());
  const finishing = useRef(false);
  const [status, setStatus] = useState<'empty' | 'saving' | 'saved' | 'error'>('empty');
  const extensions = useMemo(() => richExtensions(), []);
  const addFiles = (view: EditorView, files: File[], position?: number) => {
    const job = insertFiles(view, files, position, () => setStatus('error')).finally(() => {
      pendingFiles.current.delete(job);
    });
    pendingFiles.current.add(job);
  };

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
        addFiles(view, files);
        return true;
      },
      handleDrop: (view, event, _s, moved) => {
        const files = droppedFiles(event.dataTransfer?.files);
        if (moved || !files.length) return false;
        event.preventDefault();
        addFiles(view, files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
        return true;
      },
    },
    onUpdate: () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void save(), SAVE_DELAY);
    },
  });
  const hasContent = useEditorState({ editor, selector: ({ editor: current }) => !!current && !current.isEmpty });

  /** Write the capture to the database (or remove it again if it was emptied). */
  const save = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const write = saves.current.then(async () => {
      if (!editor) return false;
      try {
        await Promise.all(pendingFiles.current);
        const draft = { ...note.current, rich: editor.getJSON(), plain: editor.getText({ blockSeparator: '\n' }), updatedAt: Date.now() };
        if (isEffectivelyEmpty(draft)) {
          if (stored.current) await backend.deleteNotes([note.current.id], libraryId.current ?? undefined);
          stored.current = false;
          setStatus('empty');
          return true;
        }
        setStatus('saving');
        libraryId.current ??= (await backend.listLibraries()).active;
        await backend.saveNotes([toSave(draft)], libraryId.current);
        note.current = draft;
        stored.current = true;
        setStatus('saved');
        return true;
      } catch {
        setStatus('error');
        return false;
      }
    });
    saves.current = write;
    return write;
  }, [editor]);

  /** Save, hand the note to the main window, reset for next time, hide. */
  const finish = useCallback(
    async (action: 'close' | 'open' | 'append') => {
      if (finishing.current || !editor) return;
      finishing.current = true;
      editor.setEditable(false, false);
      try {
        if (!(await save())) return;
        if (action === 'append' && !stored.current) return;
        if (stored.current) {
          const { emitTo } = await import('@tauri-apps/api/event');
          await emitTo('main', 'capture-saved', {
            id: note.current.id, libraryId: libraryId.current, expand: action === 'open', append: action === 'append',
          });
        }
        if (action !== 'close') await invoke('show_main_window');
        note.current = freshNote();
        libraryId.current = null;
        stored.current = false;
        setStatus('empty');
        editor.commands.clearContent(false);
        await invoke('hide_capture');
      } catch {
        setStatus('error');
      } finally {
        editor.setEditable(true, false);
        finishing.current = false;
      }
    },
    [editor, save],
  );

  useEffect(() => {
    let off: (() => void)[] = [];
    let disposed = false;
    if (!isTauri || !editor) return;
    void (async () => {
      const { emitTo, listen } = await import('@tauri-apps/api/event');
      const listeners = await Promise.all([
        listen('capture-open', () => requestAnimationFrame(() => editor?.commands.focus('end'))),
        listen('capture-close', () => void finish('close')),
        listen('settings-changed', () => void initSettings()),
        listen<{ requestId: string }>('flush-now', async ({ payload }) => {
          const ok = await save();
          await emitTo('main', 'capture-flush-result', { requestId: payload.requestId, ok });
        }),
      ]);
      if (disposed) listeners.forEach((unlisten) => unlisten());
      else off = listeners;
    })();
    return () => { disposed = true; off.forEach((f) => f()); };
  }, [editor, finish, save]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void finish('close');
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void finish('open');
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
        <button className="icon-btn small" title="Open in Scratch (Ctrl+Enter)" onClick={() => void finish('open')}>
          <Maximize2 size={14} />
        </button>
        <button className="icon-btn small" title="Save & close (Esc)" onClick={() => void finish('close')}>
          <X size={15} />
        </button>
      </header>
      <div className="capture-body" onClick={() => editor?.commands.focus()}>
        <EditorContent editor={editor} className="pane-inner" />
      </div>
      <footer className="capture-foot">
        <span className={`cf-status s-${status}`}>
          {status === 'empty' ? 'Type or paste' : status === 'saving' ? 'Saving…' : status === 'error' ? 'Save failed' : 'Saved'}
        </span>
        <span className="grow" />
        <span className="cf-keys">
          <span><kbd>Esc</kbd> save &amp; close</span>
          <span><kbd>Ctrl Enter</kbd> open in Scratch</span>
        </span>
        <button className="btn small cf-append" disabled={!hasContent} onClick={() => void finish('append')}>
          <FolderInput size={14} /> Append to note…
        </button>
      </footer>
    </div>
  );
}
