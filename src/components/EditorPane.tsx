import { useEffect, useMemo, useRef } from 'react';
import { EditorContent, useEditor, type JSONContent } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { ClipboardCopy, ImageDown, Maximize2, ScanText, Trash2 } from 'lucide-react';
import { useStore } from '../state/store';
import { useLibraries } from '../state/libraries';
import { useSettings } from '../state/settings';
import { registerFindTarget, registerFlusher, useEditors } from '../editor/editorRegistry';
import { richExtensions } from '../editor/extensions';
import { attachmentFile, copyImage, downloadRemoteImages, droppedFiles, insertFiles, rewriteCopiedImages, stripRemoteImages, takeRemoteImages } from '../editor/images';
import type { EditorView } from '@tiptap/pm/view';
import { isTauri } from '../lib/platform';
import { richFind } from '../editor/find';
import { openAttachment, openLink, saveAttachmentAs } from '../lib/actions';
import { displayTitle } from '../lib/notes';
import { useMenu } from './ContextMenu';
import { useUi } from './uiStore';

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

/** Let the normal copy happen, then upgrade the clipboard if images were copied. */
function carryImages(view: EditorView): boolean {
  const { from, to, empty } = view.state.selection;
  if (empty) return false;
  const slice = view.state.doc.slice(from, to);
  let hasImage = false;
  slice.content.descendants((n) => {
    if (n.type.name === 'image') hasImage = true;
    return !hasImage;
  });
  if (hasImage) window.setTimeout(() => void rewriteCopiedImages(view, slice).catch(() => {}), 0);
  return false;
}

/** secondary = the right-hand note in split view: editable, but not the toolbar's target. */
export function EditorPane({ noteId, active, secondary = false }: { noteId: string; active: boolean; secondary?: boolean }) {
  const updateRich = useStore((s) => s.updateRich);
  const showToast = useStore((s) => s.showToast);
  const register = useEditors((s) => s.register);
  const markdownShortcuts = useSettings((s) => s.markdownShortcuts);
  const spellcheck = useSettings((s) => s.spellcheck);
  const pending = useRef<number | undefined>(undefined);
  const flush = useRef<() => void>(() => {});
  /** The document this editor last wrote to the store (to spot outside changes). */
  const lastDoc = useRef<JSONContent | null | undefined>(useStore.getState().notes[noteId]?.rich);

  const extensions = useMemo(
    () =>
      richExtensions({
        onCopyHex: (hex) => showToast(`Copied ${hex}`),
        onOpen: (a) => attachmentFile(a.src) && void openAttachment(attachmentFile(a.src)!, a.name),
        onSaveAs: (a) => attachmentFile(a.src) && void saveAttachmentAs(attachmentFile(a.src)!, a.name),
      }),
    [showToast],
  );
  const onFileError = (msg: string) => showToast(msg, 'error');

  const editor = useEditor(
    {
      extensions,
      content: useStore.getState().notes[noteId]?.rich ?? '',
      autofocus: active && !secondary ? 'end' : false,
      enableInputRules: markdownShortcuts,
      editorProps: {
        attributes: { class: 'prose', spellcheck: String(useSettings.getState().spellcheck) },
        transformPastedHTML: stripRemoteImages,
        handlePaste: (view, event) => {
          // Real file data (Snipping Tool, "Copy image", files from Explorer)
          // beats HTML that would only reference a remote URL.
          const files = droppedFiles(event.clipboardData?.files);
          if (files.length) {
            event.preventDefault();
            void insertFiles(view, files, undefined, onFileError);
            return true;
          }
          // Web images in pasted HTML arrive as links; offer to download them.
          const remote = takeRemoteImages();
          if (remote.length && isTauri) {
            window.setTimeout(() => {
              const n = remote.length;
              showToast(`${n} web image${n === 1 ? '' : 's'} pasted as link${n === 1 ? '' : 's'}`, undefined, {
                label: `Download ${n === 1 ? 'it' : 'them'}`,
                run: () =>
                  void downloadRemoteImages(view, remote).then(({ ok, failed }) => {
                    if (failed.length) showToast(`${ok} downloaded, ${failed.length} failed: ${failed[0]}`, 'error');
                    else showToast(`Downloaded ${ok} image${ok === 1 ? '' : 's'} into the note`);
                  }),
              });
            });
          }
          if (useSettings.getState().pastePlain) {
            const text = event.clipboardData?.getData('text/plain');
            if (text) {
              event.preventDefault();
              view.pasteText(text);
              return true;
            }
          }
          return false;
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved) return false;
          const files = droppedFiles(event.dataTransfer?.files);
          if (!files.length) return false;
          event.preventDefault();
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
          void insertFiles(view, files, at?.pos, onFileError);
          return true;
        },
        handleClick: (_view, _pos, event) => {
          const a = (event.target as HTMLElement).closest('a[href]') as HTMLAnchorElement | null;
          if (a && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            void openLink(a.getAttribute('href') ?? '');
            return true;
          }
          return false;
        },
        handleDOMEvents: {
          copy: (view) => carryImages(view),
          cut: (view) => carryImages(view),
          contextmenu: (view, event) => {
            const img = (event.target as HTMLElement).closest('img');
            if (!img || !view.dom.contains(img)) return false;
            event.preventDefault();
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
            let pos = at?.inside ?? -1;
            if (pos < 0 || view.state.doc.nodeAt(pos)?.type.name !== 'image') pos = at?.pos ?? -1;
            const src = img.getAttribute('src') ?? '';
            const file = attachmentFile(src);
            const title = displayTitle(useStore.getState().notes[noteId]);
            useMenu.getState().show(event.clientX, event.clientY, [
              { label: 'View full size', icon: <Maximize2 size={15} />, onSelect: () => useUi.getState().setLightbox(src) },
              {
                label: 'Copy image',
                icon: <ClipboardCopy size={15} />,
                onSelect: () => void copyImage(src).then(() => showToast('Image copied')).catch((e) => showToast(`Couldn't copy: ${e}`, 'error')),
              },
              {
                label: 'Save image as…',
                icon: <ImageDown size={15} />,
                disabled: !file,
                onSelect: () => file && void saveAttachmentAs(file, `${title} image.${file.split('.').pop()}`),
              },
              ...(file && isTauri ? [{
                label: 'Extract text…',
                icon: <ScanText size={15} />,
                onSelect: () => useUi.getState().setOcrImage({ file, libraryId: useLibraries.getState().active }),
              }] : []),
              { kind: 'sep' },
              {
                label: 'Remove image',
                icon: <Trash2 size={15} />,
                danger: true,
                onSelect: () => {
                  const node = view.state.doc.nodeAt(pos);
                  if (node?.type.name === 'image') view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize));
                },
              },
            ]);
            return true;
          },
        },
      },
      onUpdate: ({ editor }) => {
        window.clearTimeout(pending.current);
        flush.current = () => {
          if (pending.current === undefined) return;
          window.clearTimeout(pending.current);
          pending.current = undefined;
          const doc = editor.getJSON();
          lastDoc.current = doc;
          updateRich(noteId, doc, editor.getText({ blockSeparator: '\n' }));
        };
        pending.current = window.setTimeout(() => flush.current(), SAVE_DELAY);
      },
      // Fires before the editor tears down its schema, so a pending edit can still be read.
      onDestroy: () => flush.current(),
    },
    [noteId, markdownShortcuts],
  );

  useEffect(() => {
    if (!secondary) register(noteId, editor);
    registerFlusher(noteId, () => flush.current(), secondary);
    if (!secondary) registerFindTarget(
      noteId,
      editor && {
        setQuery: (q) => richFind.setQuery(editor.view, q),
        step: (d) => richFind.step(editor.view, d),
        replaceOne: (r) => richFind.replaceOne(editor.view, r),
        replaceAll: (r) => richFind.replaceAll(editor.view, r),
        focus: () => editor.commands.focus(),
        insertText: (text) => editor.chain().focus().insertContent(text).run(),
      },
    );
    return () => {
      if (!secondary) register(noteId, null);
      registerFlusher(noteId, null, secondary);
      if (!secondary) registerFindTarget(noteId, null);
    };
  }, [editor, noteId, register, secondary]);

  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dom.setAttribute('spellcheck', String(spellcheck));
  }, [editor, spellcheck]);

  // Numbered rows (per note, or the rich-text default): styled in editor.css.
  const ownNumbers = useStore((s) => s.notes[noteId]?.lineNumbers ?? null);
  const numbered = useSettings((s) => ownNumbers ?? s.lineNumbersRich);
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dom.classList.toggle('numbered', numbered);
  }, [editor, numbered]);

  // The note changed outside this editor (sync, restoring a version): show it,
  // unless the user has typing that hasn't been handed over yet.
  const storeDoc = useStore((s) => s.notes[noteId]?.rich);
  useEffect(() => {
    if (!editor || editor.isDestroyed || !storeDoc || storeDoc === lastDoc.current || pending.current !== undefined) return;
    lastDoc.current = storeDoc;
    editor.commands.setContent(storeDoc, { emitUpdate: false });
  }, [storeDoc, editor]);

  // After opening from search, jump to the first match.
  const reveal = useStore((s) => (s.reveal?.id === noteId ? s.reveal.term : null));

  useEffect(() => {
    if (!active || secondary || !editor || editor.isDestroyed) return;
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
