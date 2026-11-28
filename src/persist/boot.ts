import { useStore, contentToNote, type Workspace } from '../state/store';
import { previewNotes } from '../state/previewNotes';
import { isTauri, nativeWindow } from '../lib/platform';
import { useSettings } from '../state/settings';
import type { Note } from '../types';
import { backend, type NoteRow } from './backend';
import { flushAll, knownHlc, startAutosave } from './autosave';
import { startSystem } from './system';
import { startBackups } from './backups';
import { startSync } from './sync';
import { loadLibraries, useLibraries } from '../state/libraries';
import { loadCollections } from '../state/collections';
import { loadTemplates } from '../state/templates';
import { startClips } from './clips';

export function rowToNote(r: NoteRow, content: string | undefined): Note {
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
    lineNumbers: r.lineNumbers ?? null,
    groupId: r.groupId ?? null,
    conflictOf: r.conflictOf,
    conflictDevice: r.conflictDevice,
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
    if (new URLSearchParams(location.search).has('groups')) {
      // Screenshot sample: two groups and a labelled divider.
      const s = useStore.getState();
      const [meal, untitled, dye, misc, prompt, cancel] = seed.map((n) => n.id);
      s.createGroup('Projects', [prompt, cancel]);
      s.createGroup('Final Fantasy XIV', [dye, misc]);
      s.setDividerLabel(s.addDivider(untitled), 'Later');
      void meal;
    }
    return;
  }

  await loadLibraries();
  await loadCollections();
  await loadTemplates();
  const [rows, wsRaw] = await Promise.all([backend.loadIndex(), backend.getKv('workspace')]);
  let ws: Partial<Workspace> = {};
  try {
    if (wsRaw) ws = JSON.parse(wsRaw);
  } catch {
    /* fall back to an empty workspace; notes are untouched */
  }
  // Groups before notes, so membership shows straight away.
  useStore.getState().setGroups(await backend.listGroups());
  const known = new Set(rows.map((r) => r.id));
  rows.forEach((r) => r.contentHlc && knownHlc.set(r.id, r.contentHlc));
  const openIds = (ws.openIds ?? []).filter((id) => known.has(id));
  const contents = openIds.length ? await backend.loadContents(openIds) : {};
  useStore.getState().load(
    rows.map((r) => rowToNote(r, contents[r.id])),
    { ...ws, openIds },
  );
  if (ws.alwaysOnTop) void nativeWindow.setAlwaysOnTop(true);

  const tags = await backend.listTags();
  useStore.getState().setTagColors(Object.fromEntries(tags.map((t) => [t.name, t.color])));

  startAutosave(useLibraries.getState().active);
  startBackups();
  startSync();

  // Optional Trash retention (Settings → Data). Off unless the user turns it on.
  const days = useSettings.getState().trashRetentionDays;
  if (days > 0) {
    const expired = await backend.expiredTrash(days);
    if (expired.length) useStore.getState().deleteForever(expired);
  }

  // Close / tray / quick capture / quit handling (flushes saves before closing).
  await startSystem();
  // Web clips from the browser extension (persist/clips.ts).
  await startClips();
  window.addEventListener('blur', () => void flushAll());
}

/** Load a closed note's content before it is shown. */
export async function ensureLoaded(id: string) {
  const n = useStore.getState().notes[id];
  if (!n || n.loaded || !isTauri) return;
  const contents = await backend.loadContents([id]);
  if (contents[id] !== undefined) useStore.getState().hydrate(id, contents[id]);
}
