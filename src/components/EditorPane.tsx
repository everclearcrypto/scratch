import { useEffect, useMemo, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { useStore } from '../state/store';
import { registerFlusher, useEditors } from '../editor/editorRegistry';
import { richExtensions } from '../editor/extensions';
import { imageFiles, insertImages, stripRemoteImages } from '../editor/images';

const SAVE_DELAY = 250;

/** First case-insensitive match of any search word, as a document range. */
function findText(doc: PMNode, query: string): { from: number; to: number } | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  let found: { from: number; to: number } | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (!node.isText || !node.text) return;
    const text = node.text.toLowerCase();
    for (const w of words) {
      const i = text.indexOf(w);
      if (i >= 0) {
        found = { from: pos + i, to: pos + i + w.length };
        return false;
      }
    }
  });
  return found;
}

export function EditorPane({ noteId, active }: { noteId: string; active: boolean }) {
  const updateRich = useStore((s) => s.updateRich);
  const showToast = useStore((s) => s.showToast);
  const register = useEditors((s) => s.register);
  const pending = useRef<number | undefined>(undefined);
  const flush = useRef<() => void>(() => {});

  const extensions = useMemo(() => richExtensions((hex) => showToast(`Copied ${hex}`)), [showToast]);
  const onImageError = (msg: string) => showToast(msg, 'error');

  const editor = useEditor(
    {
      extensions,
      content: useStore.getState().notes[noteId]?.rich ?? '',
      autofocus: active ? 'end' : false,
      editorProps: {
        attributes: { class: 'prose', spellcheck: 'true' },
        transformPastedHTML: stripRemoteImages,
        handlePaste: (view, event) => {
          // Prefer real image data (Snipping Tool, "Copy image") over HTML that
          // would only reference a remote URL.
          const files = imageFiles(event.clipboardData?.files);
          if (!files.length) return false;
          event.preventDefault();
          void insertImages(view, files, undefined, onImageError);
          return true;
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved) return false;
          const files = imageFiles(event.dataTransfer?.files);
          if (!files.length) return false;
          event.preventDefault();
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
          void insertImages(view, files, at?.pos, onImageError);
          return true;
        },
      },
      onUpdate: ({ editor }) => {
        window.clearTimeout(pending.current);
        flush.current = () => {
          if (pending.current === undefined) return;
          window.clearTimeout(pending.current);
          pending.current = undefined;
          updateRich(noteId, editor.getJSON(), editor.getText({ blockSeparator: '\n' }));
        };
        pending.current = window.setTimeout(() => flush.current(), SAVE_DELAY);
      },
      // Fires before the editor tears down its schema, so a pending edit can still be read.
      onDestroy: () => flush.current(),
    },
    [noteId],
  );

  useEffect(() => {
    register(noteId, editor);
    registerFlusher(noteId, () => flush.current());
    return () => {
      register(noteId, null);
      registerFlusher(noteId, null);
    };
  }, [editor, noteId, register]);

  // After opening from search, jump to the first match.
  const reveal = useStore((s) => (s.reveal?.id === noteId ? s.reveal.term : null));

  useEffect(() => {
    if (!active || !editor || editor.isDestroyed) return;
    requestAnimationFrame(() => {
      if (editor.isDestroyed) return;
      if (reveal) {
        useStore.getState().setReveal(null);
        const range = findText(editor.state.doc, reveal);
        if (range) {
          editor.chain().focus().setTextSelection(range).scrollIntoView().run();
          return;
        }
      }
      editor.commands.focus(undefined, { scrollIntoView: false });
    });
  }, [active, editor, reveal]);

  return (
    <div className="pane" hidden={!active}>
      <EditorContent editor={editor} className="pane-inner" />
    </div>
  );
}
