import { useStore } from '../state/store';
import { useSettings } from '../state/settings';
import { backend } from '../persist/backend';
import { ensureLoaded } from '../persist/boot';
import { flushEditors } from '../editor/editorRegistry';
import { isTauri } from './platform';
import { buildExport, draftFromText } from './exporters';

const toast = (text: string, tone?: 'error') => useStore.getState().showToast(text, tone);

/** Save a standalone copy of a note as .txt / .md / .html. The note stays in Scratch. */
export async function saveCopy(id: string | null) {
  if (!id) return;
  if (!isTauri) return toast('Saving files works in the desktop app');
  try {
    flushEditors();
    await ensureLoaded(id);
    const note = useStore.getState().notes[id];
    if (!note) return;
    const path = await backend.exportNote(buildExport(note));
    if (path) toast(`Saved a copy to ${path}`);
  } catch (e) {
    toast(`Couldn't save the file: ${String(e)}`, 'error');
  }
}

/** Open .txt / .md files as new notes (copies; the files are not linked). */
export async function openFiles() {
  if (!isTauri) return toast('Opening files works in the desktop app');
  try {
    const files = await backend.openTextFiles();
    if (!files.length) return;
    const fmt = useSettings.getState().defaultFormat;
    const drafts = files.map((f) => draftFromText(f.name, f.text, f.ext === 'md' || f.ext === 'markdown' ? 'rich' : fmt, f.ext));
    useStore.getState().addNotes(drafts);
    toast(files.length === 1 ? `Opened “${files[0].name}”` : `Opened ${files.length} files`);
  } catch (e) {
    toast(`Couldn't open files: ${String(e)}`, 'error');
  }
}
