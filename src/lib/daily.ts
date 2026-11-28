import { useStore } from '../state/store';
import { useSettings } from '../state/settings';
import { getFindTarget } from '../editor/editorRegistry';
import { useUi } from '../components/uiStore';
import { backend } from '../persist/backend';
import { isTauri } from './platform';
import { dailyHeading, dayKey, timestamp } from './time';
import { docToText } from './convert';
import { requestCaptureDestination } from './captureAppend';

// Today's scratchpad, timestamps and clipboard notes.
// A daily note is only ever created when asked for (never automatically).

const memoryDaily = new Map<string, string>(); // browser preview

async function getDailyId(key: string): Promise<string | null> {
  return isTauri ? backend.getKv(`daily:${key}`) : (memoryDaily.get(key) ?? null);
}
async function setDailyId(key: string, id: string) {
  if (isTauri) await backend.setKv(`daily:${key}`, id);
  else memoryDaily.set(key, id);
}

/** Open today's scratchpad, creating it the first time today. Returns its id. */
export async function openDaily(): Promise<string> {
  const s = useStore.getState();
  useUi.getState().setView(null);
  const key = dayKey();
  const existing = await getDailyId(key);
  const n = existing ? s.notes[existing] : undefined;
  if (n && n.status !== 'trashed') {
    s.activate(n.id);
    return n.id;
  }
  const heading = dailyHeading();
  const rich = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: heading }] },
      { type: 'paragraph' },
    ],
  };
  const [id] = s.addNotes([{ title: null, format: 'rich', rich, plain: docToText(rich) }]);
  s.setTags(id, ['Daily']);
  await setDailyId(key, id);
  return id;
}

/** Insert the current date/time at the cursor of the active note. */
export function insertTimestamp(kind: 'date' | 'time' | 'both') {
  const { dateFormat, timeFormat } = useSettings.getState();
  const id = useStore.getState().activeId;
  const target = getFindTarget(id);
  if (!target) return;
  target.insertText(timestamp(kind, new Date(), dateFormat, timeFormat));
}

async function readClipboard(): Promise<{ text: string; images: File[]; att?: string }> {
  if (isTauri) {
    // Native read: works even when the window isn't focused (tray actions).
    const core = await import('@tauri-apps/api/core');
    const c = await core.invoke<{ text: string | null; image: string | null }>('read_clipboard');
    return c.image ? { text: '', images: [], att: c.image } : { text: c.text ?? '', images: [] };
  }
  const images: File[] = [];
  let text = '';
  try {
    for (const item of await navigator.clipboard.read()) {
      const img = item.types.find((t) => t.startsWith('image/'));
      if (img) images.push(new File([await item.getType(img)], 'clipboard.png', { type: img }));
      else if (item.types.includes('text/plain')) text += await (await item.getType('text/plain')).text();
    }
  } catch {
    text = await navigator.clipboard.readText().catch(() => '');
  }
  return { text, images };
}

/** Paste the clipboard into the active rich editor at the end (or the cursor). */
async function pasteInto(id: string, atEnd: boolean) {
  const { useEditors } = await import('../editor/editorRegistry');
  const { insertFiles } = await import('../editor/images');
  // Wait for the editor to mount after activation.
  let editor = useEditors.getState().map[id];
  for (let i = 0; !editor && i < 40; i++) {
    await new Promise((r) => setTimeout(r, 25));
    editor = useEditors.getState().map[id];
  }
  const { text, images, att } = await readClipboard();
  if (!text && !images.length && !att) {
    useStore.getState().showToast('The clipboard is empty');
    return false;
  }
  if (!editor) {
    getFindTarget(id)?.insertText(text);
    return true;
  }
  if (atEnd) editor.commands.focus('end');
  if (text) {
    if (atEnd && editor.state.doc.textContent.trim()) editor.commands.insertContent({ type: 'paragraph' });
    editor.view.pasteText(text);
  }
  if (att) editor.chain().insertContent({ type: 'image', attrs: { src: `att:${att}`, alt: 'clipboard image' } }).run();
  if (images.length) await insertFiles(editor.view, images);
  return true;
}

export async function newNoteFromClipboard(append = false) {
  useUi.getState().setView(null);
  const id = useStore.getState().newNote('rich');
  if (await pasteInto(id, false) && append) requestCaptureDestination(id);
}

export async function appendClipboardToDaily() {
  const id = await openDaily();
  if (await pasteInto(id, true)) useStore.getState().showToast("Added to today's scratchpad");
}
