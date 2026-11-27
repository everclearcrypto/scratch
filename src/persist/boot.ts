import { useStore, contentToNote, type Workspace } from '../state/store';
import { previewNotes } from '../state/previewNotes';
import { isTauri, nativeWindow } from '../lib/platform';
import { useSettings } from '../state/settings';
import type { Note } from '../types';
import { backend, type NoteRow } from './backend';
import { flushAll, startAutosave, useSaveStatus } from './autosave';
import { startBackups } from './backups';

function rowToNote(r: NoteRow, content: string | undefined): Note {
  const base: Note = {
    id: r.id,
    title: r.title,
    untitledNumber: r.untitledNumber,
    format: r.format,
    rich: null,
    plain: r.plainText,
    status: r.status,
    tags: r.tags,
    pinned: r.pinned,
    color: r.color,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    openedAt: r.openedAt,
    trashedAt: r.trashedAt,
    prevStatus: r.prevStatus,
    hasImages: r.hasImages,
    syntax: r.syntax,
    loaded: false,
  };
  if (content === undefined) return base;
  const parsed = contentToNote(r.format, content);
  return { ...base, ...parsed, plain: parsed.format === 'plain' ? parsed.plain : r.plainText, loaded: true };
}

/** Restore the saved session. Only open notes' content is loaded up front. */
export async function boot() {
  if (!isTauri) {
    // Browser preview (design screenshots): sample notes, nothing saved.
    const seed = previewNotes();
    useStore.getState().load(seed, { openIds: seed.map((n) => n.id), activeId: seed[1].id });
    return;
  }

  const [rows, wsRaw] = await Promise.all([backend.loadIndex(), backend.getKv('workspace')]);
  let ws: Partial<Workspace> = {};
  try {
    if (wsRaw) ws = JSON.parse(wsRaw);
  } catch {
    /* fall back to an empty workspace; notes are untouched */
  }
  const known = new Set(rows.map((r) => r.id));
  const openIds = (ws.openIds ?? []).filter((id) => known.has(id));
  const contents = openIds.length ? await backend.loadContents(openIds) : {};
  useStore.getState().load(
    rows.map((r) => rowToNote(r, contents[r.id])),
    { ...ws, openIds },
  );
  if (ws.alwaysOnTop) void nativeWindow.setAlwaysOnTop(true);

  const tags = await backend.listTags();
  useStore.getState().setTagColors(Object.fromEntries(tags.map((t) => [t.name, t.color])));

  startAutosave();
  startBackups();

  // Optional Trash retention (Settings → Data). Off unless the user turns it on.
  const days = useSettings.getState().trashRetentionDays;
  if (days > 0) {
    const expired = await backend.expiredTrash(days);
    if (expired.length) useStore.getState().deleteForever(expired);
  }

  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  // The window closes once this resolves, so every pending edit is on disk first.
  // If the final save fails, stay open and say so; a second close quits anyway.
  let warnedUnsaved = false;
  await getCurrentWindow().onCloseRequested(async (event) => {
    await flushAll();
    if (useSaveStatus.getState().state === 'error' && !warnedUnsaved) {
      warnedUnsaved = true;
      event.preventDefault();
      useStore.getState().showToast("Your latest changes couldn't be saved. Close again to quit anyway.", 'error');
    }
  });
  window.addEventListener('blur', () => void flushAll());
}

/** Load a closed note's content before it is shown. */
export async function ensureLoaded(id: string) {
  const n = useStore.getState().notes[id];
  if (!n || n.loaded || !isTauri) return;
  const contents = await backend.loadContents([id]);
  if (contents[id] !== undefined) useStore.getState().hydrate(id, contents[id]);
}
