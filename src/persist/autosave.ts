import { create } from 'zustand';
import { useStore, type AppState, type Workspace } from '../state/store';
import { flushEditors } from '../editor/editorRegistry';
import type { Note } from '../types';
import { displayTitle, hasImage } from '../lib/notes';
import { backend, type NoteSave } from './backend';

// Watches the store and writes changes to the database shortly after they
// happen. Edits are already debounced ~250 ms by the editor, so a keystroke is
// on disk within ~0.6 s. Failed writes are retried and never dropped.

const SAVE_DELAY = 350;
const RETRY_DELAY = 3000;

export type SaveState = 'saved' | 'saving' | 'error';
export const useSaveStatus = create<{ state: SaveState; error: string | null; at: number }>(() => ({
  state: 'saved',
  error: null,
  at: Date.now(),
}));

const WS_KEYS: (keyof Workspace)[] = ['openIds', 'activeId', 'closedStack', 'sidebarWidth', 'alwaysOnTop', 'layout', 'dividers', 'collapsed', 'closedGroups'];

/** Content clock each note's text is based on (sent as baseHlc). */
export const knownHlc = new Map<string, string>();
/** Notes removed because sync deleted them: don't send deletes back. */
const remoteDeleted = new Set<string>();
export function markRemoteDeleted(ids: string[]) {
  ids.forEach((id) => remoteDeleted.add(id));
}
/** Called with conflict copies the database created during a save. */
let onConflicts: (ids: string[]) => void = () => {};
export function setConflictHandler(fn: (ids: string[]) => void) {
  onConflicts = fn;
}

const dirty = new Set<string>();
const deleted = new Set<string>();
const groupsDirty = new Set<string>();
const groupsDeleted = new Set<string>();
let workspaceDirty = false;
let timer: number | undefined;
let chain: Promise<void> = Promise.resolve();
let libraryId: string | undefined;

export function toSave(n: Note): NoteSave {
  return {
    id: n.id,
    title: n.title,
    untitledNumber: n.untitledNumber,
    format: n.format,
    content: n.loaded ? (n.format === 'rich' ? JSON.stringify(n.rich) : n.plain) : null,
    plainText: n.plain,
    hasImages: n.loaded && hasImage(n.rich),
    searchTitle: displayTitle(n),
    tags: n.tags,
    trashedAt: n.trashedAt,
    prevStatus: n.prevStatus,
    syntax: n.syntax ?? null,
    lineNumbers: n.lineNumbers ?? null,
    groupId: n.groupId ?? null,
    baseHlc: n.loaded ? (knownHlc.get(n.id) ?? null) : null,
    status: n.status,
    pinned: n.pinned,
    color: n.color,
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
    openedAt: n.openedAt,
  };
}

export function workspaceOf(s: AppState): Workspace {
  return {
    openIds: s.openIds,
    activeId: s.activeId,
    closedStack: s.closedStack,
    sidebarWidth: s.sidebarWidth,
    alwaysOnTop: s.alwaysOnTop,
    layout: s.layout,
    dividers: s.dividers,
    collapsed: s.collapsed,
    closedGroups: s.closedGroups,
  };
}

function schedule(delay = SAVE_DELAY) {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void flush(), delay);
}

const pending = () => dirty.size || deleted.size || groupsDirty.size || groupsDeleted.size || workspaceDirty;

async function run() {
  if (!pending()) return;
  const s = useStore.getState();
  const ids = [...dirty];
  const del = [...deleted];
  const gIds = [...groupsDirty];
  const gDel = [...groupsDeleted];
  const ws = workspaceDirty;
  dirty.clear();
  deleted.clear();
  groupsDirty.clear();
  groupsDeleted.clear();
  workspaceDirty = false;

  useSaveStatus.setState({ state: 'saving' });
  try {
    // Groups first, so a note never points at a group that isn't saved yet.
    const groupSaves = gIds.map((id) => s.groups[id]).filter(Boolean);
    if (groupSaves.length) await backend.saveGroups(groupSaves);
    const saves = ids.map((id) => s.notes[id]).filter(Boolean).map(toSave);
    if (saves.length) {
      const out = await backend.saveNotes(saves, libraryId);
      for (const [id, h] of Object.entries(out?.hlcs ?? {})) knownHlc.set(id, h);
      if (out?.conflicts?.length) onConflicts(out.conflicts);
    }
    if (del.length) await backend.deleteNotes(del, libraryId);
    if (gDel.length) await backend.deleteGroups(gDel);
    if (ws) await backend.setKv('workspace', JSON.stringify(workspaceOf(s)), libraryId);
    if (!pending()) useSaveStatus.setState({ state: 'saved', error: null, at: Date.now() });
  } catch (e) {
    // Put everything back; the newest in-memory state is written on retry.
    ids.forEach((id) => dirty.add(id));
    del.forEach((id) => deleted.add(id));
    gIds.forEach((id) => groupsDirty.add(id));
    gDel.forEach((id) => groupsDeleted.add(id));
    if (ws) workspaceDirty = true;
    useSaveStatus.setState({ state: 'error', error: String(e) });
    schedule(RETRY_DELAY);
  }
}

/** Write everything pending now. Calls are serialised. */
export function flush(): Promise<void> {
  window.clearTimeout(timer);
  chain = chain.then(run, run);
  return chain;
}

/** Push editor-pending edits into the store, then write them. Used before quitting. */
export async function flushAll() {
  flushEditors();
  await flush();
}

/** A transition that would close or replace the current workspace needs a successful save. */
export async function flushRequired() {
  do {
    await flushAll();
    const result = useSaveStatus.getState();
    if (result.state === 'error') throw new Error(result.error ?? 'Could not save your changes');
    flushEditors();
  } while (pending());
}

export function startAutosave(activeLibraryId: string) {
  libraryId = activeLibraryId;
  useStore.subscribe((s, prev) => {
    let changed = false;
    if (s.notes !== prev.notes) {
      for (const id in s.notes) {
        if (s.notes[id] !== prev.notes[id]) {
          dirty.add(id);
          deleted.delete(id);
          changed = true;
        }
      }
      for (const id in prev.notes) {
        if (!(id in s.notes)) {
          if (remoteDeleted.delete(id)) continue;
          deleted.add(id);
          dirty.delete(id);
          changed = true;
        }
      }
    }
    if (s.groups !== prev.groups) {
      for (const id in s.groups) {
        if (s.groups[id] !== prev.groups[id]) {
          groupsDirty.add(id);
          groupsDeleted.delete(id);
          changed = true;
        }
      }
      for (const id in prev.groups) {
        if (!(id in s.groups)) {
          groupsDeleted.add(id);
          groupsDirty.delete(id);
          changed = true;
        }
      }
    }
    if (WS_KEYS.some((k) => s[k] !== prev[k])) {
      workspaceDirty = true;
      changed = true;
    }
    if (changed) schedule();
  });
}
