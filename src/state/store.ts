import { create } from 'zustand';
import type { JSONContent } from '@tiptap/react';
import type { Note, NoteDraft, NoteFormat, NoteStatus, TabColor } from '../types';
import { displayTitle, isEffectivelyEmpty, newId } from '../lib/notes';
import { useSettings } from './settings';

// Workspace + notes. Persistence (persist/autosave.ts) watches this store and
// writes changes to the local database; nothing here talks to disk directly.

export interface Workspace {
  openIds: string[];
  activeId: string | null;
  closedStack: string[];
  sidebarWidth: number;
  alwaysOnTop: boolean;
}

export interface AppState extends Workspace {
  notes: Record<string, Note>;
  switcherOpen: boolean;
  renaming: { id: string; where: 'tab' | 'sidebar' } | null;
  toast: Toast | null;
  tagColors: Record<string, TabColor | null>;
  /** After opening from search: scroll to and select this text. */
  reveal: { id: string; term: string } | null;

  load: (notes: Note[], ws: Partial<Workspace>) => void;
  newNote: (format?: NoteFormat) => string;
  addNotes: (drafts: NoteDraft[]) => string[];
  hydrate: (id: string, content: string) => void;
  activate: (id: string) => void;
  cycle: (dir: 1 | -1) => void;
  close: (id: string) => void;
  closeMany: (ids: string[]) => void;
  reopenClosed: () => void;
  reorder: (id: string, overId: string) => void;
  rename: (id: string, title: string | null) => void;
  setColor: (id: string, color: TabColor | null) => void;
  togglePin: (id: string) => void;
  duplicate: (id: string) => void;
  updateRich: (id: string, doc: JSONContent, text: string) => void;
  updatePlain: (id: string, text: string) => void;
  setSidebarWidth: (w: number) => void;
  setAlwaysOnTop: (v: boolean) => void;
  setSwitcher: (open: boolean) => void;
  setRenaming: (r: { id: string; where: 'tab' | 'sidebar' } | null) => void;
  showToast: (text: string, tone?: 'error', action?: Toast['action']) => void;
  setReveal: (r: AppState['reveal']) => void;

  saveToLibrary: (id: string, opts: { title: string | null; tags: string[]; close: boolean }) => void;
  setTags: (id: string, tags: string[]) => void;
  setSyntax: (id: string, syntax: string | null) => void;
  /** null: follow the setting again. */
  setLineNumbers: (id: string, on: boolean | null) => void;
  archive: (ids: string[]) => void;
  trash: (ids: string[]) => void;
  restore: (ids: string[]) => void;
  moveToInbox: (ids: string[]) => void;
  deleteForever: (ids: string[]) => void;
  replaceContent: (id: string, format: NoteFormat, content: string, plain: string) => void;
  setTagColors: (colors: Record<string, TabColor | null>) => void;
  /** Add a note created elsewhere (quick capture window) and open its tab. */
  insertNote: (note: Note, activate: boolean) => void;
  renameTagLocal: (from: string, to: string) => void;
  deleteTagLocal: (name: string) => void;
}

export interface Toast {
  id: number;
  text: string;
  tone?: 'error';
  action?: { label: string; run: () => void };
}

const pinnedFirst = (ids: string[], notes: Record<string, Note>) => [
  ...ids.filter((id) => notes[id]?.pinned),
  ...ids.filter((id) => !notes[id]?.pinned),
];

function nextUntitled(s: AppState): number {
  const used = new Set(
    s.openIds
      .map((id) => s.notes[id])
      .filter((n) => n && n.title === null && n.plain.trim() === '')
      .map((n) => n.untitledNumber),
  );
  let n = 1;
  while (used.has(n)) n++;
  return n;
}

const emptyDoc = (): JSONContent => ({ type: 'doc', content: [{ type: 'paragraph' }] });

/** Parse stored content. Unreadable rich JSON is kept as plain text rather than lost. */
export function contentToNote(format: NoteFormat, content: string): Pick<Note, 'format' | 'rich' | 'plain'> {
  if (format === 'plain') return { format, rich: null, plain: content };
  try {
    const rich = content ? (JSON.parse(content) as JSONContent) : emptyDoc();
    return { format, rich, plain: '' };
  } catch {
    return { format: 'plain', rich: null, plain: content };
  }
}

let toastSeq = 0;

/** Trim, drop empties and case-insensitive duplicates, keep order. */
export function cleanTags(tags: string[]): string[] {
  const seen = new Set<string>();
  return tags
    .map((t) => t.trim().replace(/\s+/g, ' '))
    .filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
}

function patch(id: string, changes: Partial<Note>) {
  useStore.setState((s) => (s.notes[id] ? { notes: { ...s.notes, [id]: { ...s.notes[id], ...changes } } } : s));
}

function snapshotStatus(ids: string[]) {
  const notes = useStore.getState().notes;
  const open = useStore.getState().openIds;
  return ids.map((id) => ({ id, status: notes[id]?.status, prevStatus: notes[id]?.prevStatus ?? null, trashedAt: notes[id]?.trashedAt ?? null, wasOpen: open.includes(id) }));
}

function undoStatus(before: ReturnType<typeof snapshotStatus>): Toast['action'] {
  return {
    label: 'Undo',
    run: () => {
      before.forEach((b) => b.status && patch(b.id, { status: b.status, prevStatus: b.prevStatus, trashedAt: b.trashedAt }));
      const reopen = before.filter((b) => b.wasOpen).map((b) => b.id);
      reopen.forEach((id) => useStore.getState().activate(id));
    },
  };
}

export const useStore = create<AppState>((set, get) => ({
  notes: {},
  openIds: [],
  activeId: null,
  closedStack: [],
  sidebarWidth: 260,
  alwaysOnTop: false,
  switcherOpen: false,
  renaming: null,
  toast: null,
  tagColors: {},
  reveal: null,

  load: (notes, ws) =>
    set(() => {
      const map = Object.fromEntries(notes.map((n) => [n.id, n]));
      const openIds = pinnedFirst((ws.openIds ?? []).filter((id) => map[id]), map);
      const activeId = ws.activeId && openIds.includes(ws.activeId) ? ws.activeId : (openIds[0] ?? null);
      return {
        notes: map,
        openIds,
        activeId,
        closedStack: (ws.closedStack ?? []).filter((id) => map[id] && !openIds.includes(id)),
        sidebarWidth: ws.sidebarWidth ?? 260,
        alwaysOnTop: ws.alwaysOnTop ?? false,
      };
    }),

  newNote: (format) => {
    const s = get();
    const fmt = format ?? useSettings.getState().defaultFormat;
    const now = Date.now();
    const note: Note = {
      id: newId(),
      title: null,
      untitledNumber: nextUntitled(s),
      format: fmt,
      rich: fmt === 'rich' ? emptyDoc() : null,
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
    set({ notes: { ...s.notes, [note.id]: note }, openIds: [...s.openIds, note.id], activeId: note.id });
    return note.id;
  },

  addNotes: (drafts) => {
    if (!drafts.length) return [];
    const s = get();
    const now = Date.now();
    const notes = { ...s.notes };
    const ids: string[] = [];
    drafts.forEach((d, i) => {
      const id = newId();
      ids.push(id);
      notes[id] = {
        id,
        title: d.title,
        untitledNumber: 1,
        format: d.format,
        rich: d.format === 'rich' ? (d.rich ?? emptyDoc()) : null,
        plain: d.plain,
        status: 'scratch',
        tags: [],
        pinned: false,
        color: null,
        createdAt: now + i, // keeps import order stable when sorting by date
        updatedAt: now + i,
        openedAt: now + i,
        trashedAt: null,
        prevStatus: null,
        loaded: true,
      };
    });
    set({ notes, openIds: [...s.openIds, ...ids], activeId: ids[0] });
    return ids;
  },

  hydrate: (id, content) =>
    set((s) => {
      const n = s.notes[id];
      if (!n || n.loaded) return s;
      const parsed = contentToNote(n.format, content);
      // Rich notes keep their stored plain_text (search/titles); plain notes use the content.
      const plain = parsed.format === 'plain' ? parsed.plain : n.plain;
      return { notes: { ...s.notes, [id]: { ...n, ...parsed, plain, loaded: true } } };
    }),

  activate: (id) =>
    set((s) => {
      const n = s.notes[id];
      if (!n) return s;
      const openIds = s.openIds.includes(id) ? s.openIds : [...s.openIds, id];
      return {
        activeId: id,
        openIds,
        closedStack: s.closedStack.filter((x) => x !== id),
        notes: { ...s.notes, [id]: { ...n, openedAt: Date.now() } },
      };
    }),

  cycle: (dir) => {
    const { openIds, activeId } = get();
    if (openIds.length < 2 || !activeId) return;
    const i = openIds.indexOf(activeId);
    get().activate(openIds[(i + dir + openIds.length) % openIds.length]);
  },

  close: (id) => get().closeMany([id]),

  closeMany: (ids) =>
    set((s) => {
      const closing = new Set(ids.filter((id) => s.openIds.includes(id)));
      if (!closing.size) return s;
      const openIds = s.openIds.filter((id) => !closing.has(id));
      let activeId = s.activeId;
      if (activeId && closing.has(activeId)) {
        const idx = s.openIds.indexOf(activeId);
        const after = s.openIds.slice(idx + 1).find((id) => !closing.has(id));
        const before = s.openIds.slice(0, idx).reverse().find((id) => !closing.has(id));
        activeId = after ?? before ?? null;
      }
      const notes = { ...s.notes };
      let closedStack = s.closedStack.filter((id) => !closing.has(id));
      for (const id of closing) {
        const n = notes[id];
        // Only a completely empty, untouched scratchpad is discarded. Everything else is kept.
        if (n && n.status === 'scratch' && n.loaded && isEffectivelyEmpty(n)) delete notes[id];
        else if (n && n.status !== 'trashed') closedStack.push(id);
      }
      closedStack = closedStack.slice(-50);
      return { openIds, activeId, notes, closedStack };
    }),

  reopenClosed: () => {
    const s = get();
    const stack = [...s.closedStack];
    let id: string | undefined;
    while ((id = stack.pop()) && !s.notes[id]);
    if (!id) return;
    const at = s.activeId ? s.openIds.indexOf(s.activeId) + 1 : s.openIds.length;
    const openIds = [...s.openIds];
    openIds.splice(at, 0, id);
    set({ closedStack: stack, openIds: pinnedFirst(openIds, s.notes), activeId: id });
    get().showToast(`Reopened “${displayTitle(s.notes[id])}”`);
  },

  reorder: (id, overId) =>
    set((s) => {
      const from = s.openIds.indexOf(id);
      const to = s.openIds.indexOf(overId);
      if (from < 0 || to < 0 || from === to) return s;
      const openIds = [...s.openIds];
      openIds.splice(to, 0, openIds.splice(from, 1)[0]);
      return { openIds: pinnedFirst(openIds, s.notes) };
    }),

  rename: (id, title) =>
    set((s) => {
      const n = s.notes[id];
      if (!n) return s;
      const t = title?.trim() || null;
      return { notes: { ...s.notes, [id]: { ...n, title: t, updatedAt: Date.now() } }, renaming: null };
    }),

  setColor: (id, color) =>
    set((s) => (s.notes[id] ? { notes: { ...s.notes, [id]: { ...s.notes[id], color } } } : s)),

  togglePin: (id) =>
    set((s) => {
      const n = s.notes[id];
      if (!n) return s;
      const notes = { ...s.notes, [id]: { ...n, pinned: !n.pinned } };
      // Newly pinned: end of the pinned group. Unpinned: start of the rest.
      const others = s.openIds.filter((x) => x !== id);
      const pinned = others.filter((x) => notes[x].pinned);
      const rest = others.filter((x) => !notes[x].pinned);
      return { notes, openIds: [...pinned, id, ...rest] };
    }),

  duplicate: (id) =>
    set((s) => {
      const n = s.notes[id];
      if (!n || !n.loaded) return s;
      const now = Date.now();
      const copy: Note = {
        ...structuredClone(n),
        id: newId(),
        title: `${displayTitle(n)} (copy)`,
        pinned: false,
        createdAt: now,
        updatedAt: now,
        openedAt: now,
      };
      const openIds = [...s.openIds];
      openIds.splice(openIds.indexOf(id) + 1, 0, copy.id);
      return { notes: { ...s.notes, [copy.id]: copy }, openIds: pinnedFirst(openIds, s.notes), activeId: copy.id };
    }),

  updateRich: (id, doc, text) =>
    set((s) => (s.notes[id] ? { notes: { ...s.notes, [id]: { ...s.notes[id], rich: doc, plain: text, updatedAt: Date.now() } } } : s)),

  updatePlain: (id, text) =>
    set((s) => (s.notes[id] ? { notes: { ...s.notes, [id]: { ...s.notes[id], plain: text, updatedAt: Date.now() } } } : s)),

  setSidebarWidth: (w) => set({ sidebarWidth: w }),
  setAlwaysOnTop: (v) => set({ alwaysOnTop: v }),
  setSwitcher: (open) => set({ switcherOpen: open }),
  setRenaming: (r) => set({ renaming: r }),
  showToast: (text, tone, action) => {
    const id = ++toastSeq;
    set({ toast: { id, text, tone, action } });
    window.setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, tone === 'error' || action ? 6000 : 2200);
  },
  setReveal: (r) => set({ reveal: r }),

  saveToLibrary: (id, { title, tags, close }) => {
    const n = get().notes[id];
    if (!n) return;
    const wasLibrary = n.status === 'library';
    patch(id, { title: title?.trim() || null, tags: cleanTags(tags), status: 'library', updatedAt: Date.now() });
    if (close) get().close(id);
    get().showToast(wasLibrary ? 'Library note updated' : close ? 'Saved to Library and closed' : 'Saved to Library');
  },
  setTags: (id, tags) => patch(id, { tags: cleanTags(tags) }),
  setSyntax: (id, syntax) => patch(id, { syntax }),
  setLineNumbers: (id, on) => patch(id, { lineNumbers: on }),

  archive: (ids) => {
    const before = snapshotStatus(ids);
    ids.forEach((id) => patch(id, { status: 'archived' }));
    get().closeMany(ids);
    get().showToast(ids.length === 1 ? 'Archived' : `Archived ${ids.length} notes`, undefined, undoStatus(before));
  },
  trash: (ids) => {
    const before = snapshotStatus(ids);
    const now = Date.now();
    ids.forEach((id) => {
      const n = get().notes[id];
      if (n && n.status !== 'trashed') patch(id, { prevStatus: n.status, status: 'trashed', trashedAt: now });
    });
    get().closeMany(ids);
    set((s) => ({ closedStack: s.closedStack.filter((x) => !ids.includes(x)) }));
    get().showToast(ids.length === 1 ? 'Moved to Trash' : `Moved ${ids.length} notes to Trash`, undefined, undoStatus(before));
  },
  restore: (ids) => {
    ids.forEach((id) => {
      const n = get().notes[id];
      if (!n) return;
      const status: NoteStatus = n.status === 'trashed' ? (n.prevStatus ?? 'library') : n.status === 'archived' ? 'library' : n.status;
      patch(id, { status, prevStatus: null, trashedAt: null });
    });
    get().showToast(ids.length === 1 ? 'Restored' : `Restored ${ids.length} notes`);
  },
  moveToInbox: (ids) => ids.forEach((id) => patch(id, { status: 'scratch' })),
  deleteForever: (ids) =>
    set((s) => {
      const notes = { ...s.notes };
      ids.forEach((id) => delete notes[id]);
      const openIds = s.openIds.filter((id) => !ids.includes(id));
      return {
        notes,
        openIds,
        activeId: s.activeId && ids.includes(s.activeId) ? (openIds[0] ?? null) : s.activeId,
        closedStack: s.closedStack.filter((id) => !ids.includes(id)),
      };
    }),
  replaceContent: (id, format, content, plain) => {
    const parsed = contentToNote(format, content);
    patch(id, { ...parsed, plain: parsed.format === 'plain' ? parsed.plain : plain, loaded: true, updatedAt: Date.now() });
  },
  setTagColors: (colors) => set({ tagColors: colors }),
  insertNote: (note, activate) =>
    set((s) => ({
      notes: { ...s.notes, [note.id]: note },
      openIds: s.openIds.includes(note.id) ? s.openIds : [...s.openIds, note.id],
      activeId: activate || !s.activeId ? note.id : s.activeId,
    })),
  renameTagLocal: (from, to) =>
    set((s) => {
      const notes = { ...s.notes };
      for (const n of Object.values(s.notes)) {
        if (n.tags.some((t) => t.toLowerCase() === from.toLowerCase()))
          notes[n.id] = { ...n, tags: cleanTags(n.tags.map((t) => (t.toLowerCase() === from.toLowerCase() ? to : t))) };
      }
      const tagColors = { ...s.tagColors };
      if (!(to in tagColors)) tagColors[to] = tagColors[from] ?? null;
      delete tagColors[from];
      return { notes, tagColors };
    }),
  deleteTagLocal: (name) =>
    set((s) => {
      const notes = { ...s.notes };
      for (const n of Object.values(s.notes)) {
        if (n.tags.some((t) => t.toLowerCase() === name.toLowerCase()))
          notes[n.id] = { ...n, tags: n.tags.filter((t) => t.toLowerCase() !== name.toLowerCase()) };
      }
      const tagColors = { ...s.tagColors };
      delete tagColors[name];
      return { notes, tagColors };
    }),
}));
