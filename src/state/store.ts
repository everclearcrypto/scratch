import { create } from 'zustand';
import type { JSONContent } from '@tiptap/react';
import { TAB_COLORS, type Note, type NoteDraft, type NoteFormat, type NoteGroup, type NoteStatus, type TabColor } from '../types';
import { displayTitle, isEffectivelyEmpty, newId } from '../lib/notes';
import { applyDrop, arrange, arrayMove, canReopenGroupNote, dividerKey, groupKey, groupOf, isGroupKey, membersByGroup, notesInGroup, type Divider } from '../lib/arrange';
import { flushEditors } from '../editor/editorRegistry';
import { useSettings } from './settings';

// Workspace + notes. Persistence (persist/autosave.ts) watches this store and
// writes changes to the local database; nothing here talks to disk directly.

export interface Workspace {
  openIds: string[];
  activeId: string | null;
  closedStack: string[];
  sidebarWidth: number;
  alwaysOnTop: boolean;
  /** Sidebar order of groups, dividers and loose notes (lib/arrange.ts). Per PC. */
  layout: string[];
  dividers: Record<string, Divider>;
  /** Folded groups (ids). Per PC. */
  collapsed: string[];
  /** Closed groups and the tab order each had when closed. Per PC. */
  closedGroups: Record<string, string[]>;
}

export interface AppState extends Workspace {
  notes: Record<string, Note>;
  switcherOpen: boolean;
  renaming: { id: string; where: 'tab' | 'sidebar' } | null;
  toast: Toast | null;
  tagColors: Record<string, TabColor | null>;
  /** Sidebar groups (synced). Membership is each note's groupId. */
  groups: Record<string, NoteGroup>;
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
  addTags: (ids: string[], tags: string[]) => number;
  removeTags: (ids: string[], tags: string[]) => number;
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

  setGroups: (groups: NoteGroup[]) => void;
  /** New group holding these notes (placed where the first one is). Returns its id. */
  createGroup: (name: string, noteIds: string[]) => string;
  /** Move notes into a group, or out of any (null). */
  moveToGroup: (ids: string[], groupId: string | null) => void;
  renameGroup: (id: string, name: string) => void;
  setGroupColor: (id: string, color: TabColor | null) => void;
  toggleCollapsed: (id: string, collapsed?: boolean) => void;
  /** Remove the group; its notes stay where they are, loose. */
  ungroup: (id: string) => void;
  newNoteInGroup: (groupId: string) => void;
  /** Reopen the group's eligible closed notes and return whether any opened. */
  reopenGroup: (groupId: string) => boolean;
  closeGroup: (groupId: string) => void;
  reorderGroups: (id: string, overId: string) => void;
  /** Divider after this item (note id or layout key), or at the end. */
  addDivider: (after: string | null) => string;
  setDividerLabel: (id: string, label: string) => void;
  removeDivider: (id: string) => void;
  /** Drag and drop in the sidebar / tab bar (see applyDrop). */
  drop: (flat: string[], dragged: string, over: string) => void;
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

const GROUP_COLORS: TabColor[] = ['teal', 'pink', 'orange', 'green', 'violet', 'yellow', 'blue', 'red'];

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

function closeTabs(s: AppState, ids: string[], keepEmpty = false) {
  const closing = new Set(ids.filter((id) => s.openIds.includes(id)));
  if (!closing.size) return null;
  const openIds = s.openIds.filter((id) => !closing.has(id));
  let activeId = s.activeId;
  if (activeId && closing.has(activeId)) {
    const idx = s.openIds.indexOf(activeId);
    const after = s.openIds.slice(idx + 1).find((id) => !closing.has(id));
    const before = s.openIds.slice(0, idx).reverse().find((id) => !closing.has(id));
    activeId = after ?? before ?? null;
  }
  const notes = { ...s.notes };
  const closedStack = s.closedStack.filter((id) => !closing.has(id));
  for (const id of closing) {
    const note = notes[id];
    if (!keepEmpty && note?.status === 'scratch' && note.loaded && isEffectivelyEmpty(note)) delete notes[id];
    else if (note && note.status !== 'trashed') closedStack.push(id);
  }
  return { openIds, activeId, notes, closedStack: closedStack.slice(-50) };
}

function withoutClosedGroup(closedGroups: Workspace['closedGroups'], id: string) {
  const next = { ...closedGroups };
  delete next[id];
  return next;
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
  groups: {},
  layout: [],
  dividers: {},
  collapsed: [],
  closedGroups: {},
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
        layout: Array.isArray(ws.layout) ? ws.layout.filter((k) => typeof k === 'string') : [],
        dividers: ws.dividers && typeof ws.dividers === 'object' ? ws.dividers : {},
        collapsed: Array.isArray(ws.collapsed) ? ws.collapsed : [],
        closedGroups: Object.fromEntries(Object.entries(ws.closedGroups ?? {}).filter(([, ids]) => Array.isArray(ids))),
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

  closeMany: (ids) => {
    flushEditors(ids);
    set((s) => closeTabs(s, ids) ?? s);
  },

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
  addTags: (ids, tags) => {
    const additions = cleanTags(tags);
    if (!additions.length) return 0;
    const s = get();
    const notes = { ...s.notes };
    let changed = 0;
    for (const id of new Set(ids)) {
      const note = notes[id];
      if (!note || note.status === 'trashed') continue;
      const merged = cleanTags([...note.tags, ...additions]);
      if (merged.length === note.tags.length) continue;
      notes[id] = { ...note, tags: merged };
      changed++;
    }
    if (changed) set({ notes });
    return changed;
  },
  removeTags: (ids, tags) => {
    const removing = new Set(cleanTags(tags).map((tag) => tag.toLowerCase()));
    const s = get();
    const notes = { ...s.notes };
    let changed = 0;
    for (const id of new Set(ids)) {
      const note = notes[id];
      if (!note || note.status === 'trashed') continue;
      const remaining = note.tags.filter((tag) => !removing.has(tag.toLowerCase()));
      if (remaining.length === note.tags.length) continue;
      notes[id] = { ...note, tags: remaining };
      changed++;
    }
    if (changed) set({ notes });
    return changed;
  },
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

  setGroups: (list) => set((s) => {
    const groups = Object.fromEntries(list.map((g) => [g.id, g]));
    const closedGroups = Object.keys(s.closedGroups).filter((id) => !groups[id]).reduce(withoutClosedGroup, s.closedGroups);
    return { groups, closedGroups };
  }),

  createGroup: (name, noteIds) => {
    const s = get();
    const id = newId();
    // Next colour nobody uses yet, like browser tab groups. Colours that stand
    // apart from the blue/violet accent come first.
    const used = new Set(Object.values(s.groups).map((g) => g.color));
    const order = GROUP_COLORS.filter((c) => TAB_COLORS.includes(c));
    const color = order.find((c) => !used.has(c)) ?? order[Object.keys(s.groups).length % order.length];
    const groups = { ...s.groups, [id]: { id, name: name.trim() || 'Group', color } };
    const ids = noteIds.filter((x) => s.notes[x]);
    const notes = { ...s.notes };
    ids.forEach((x) => (notes[x] = { ...notes[x], groupId: id, pinned: false }));
    // The group takes the first note's place; its notes gather there.
    const first = ids.find((x) => s.openIds.includes(x));
    let layout = s.layout;
    let openIds = s.openIds;
    if (first) {
      const from = groupOf(s.notes[first], s.groups);
      const firstKey = from ? groupKey(from) : first;
      const at = s.layout.indexOf(firstKey);
      layout = [...s.layout];
      layout.splice(at < 0 ? layout.length : isGroupKey(firstKey) ? at + 1 : at, 0, groupKey(id));
      const rest = s.openIds.filter((x) => !ids.includes(x));
      const pos = s.openIds.filter((x) => !ids.includes(x) || x === first).indexOf(first);
      openIds = [...rest.slice(0, pos), ...ids.filter((x) => s.openIds.includes(x)), ...rest.slice(pos)];
    }
    set({ groups, notes, layout, openIds });
    return id;
  },

  moveToGroup: (ids, groupId) =>
    set((s) => {
      if (groupId && !s.groups[groupId]) return s;
      const notes = { ...s.notes };
      const moving = ids.filter((x) => notes[x]);
      if (!moving.length) return s;
      const leaving = moving.map((x) => groupOf(notes[x], s.groups));
      moving.forEach((x) => (notes[x] = { ...notes[x], groupId, ...(groupId ? { pinned: false } : {}) }));
      // Tab order decides where they land: at the end of the new group, or
      // just after the group they left.
      const rest = s.openIds.filter((x) => !moving.includes(x));
      const open = moving.filter((x) => s.openIds.includes(x));
      const members = membersByGroup(s);
      const anchorGroup = groupId ?? leaving.find(Boolean) ?? null;
      const last = anchorGroup ? (members.get(anchorGroup) ?? []).filter((x) => !moving.includes(x)).pop() : undefined;
      let at = last ? rest.indexOf(last) + 1 : rest.length;
      if (!last && anchorGroup && !groupId) at = Math.max(0, s.openIds.indexOf(open[0]));
      const openIds = [...rest.slice(0, at), ...open, ...rest.slice(at)];
      return { notes, openIds };
    }),

  renameGroup: (id, name) =>
    set((s) => (s.groups[id] ? { groups: { ...s.groups, [id]: { ...s.groups[id], name: name.trim() || s.groups[id].name } } } : s)),
  setGroupColor: (id, color) => set((s) => (s.groups[id] ? { groups: { ...s.groups, [id]: { ...s.groups[id], color } } } : s)),
  toggleCollapsed: (id, collapsed) =>
    set((s) => {
      const now = s.collapsed.includes(id);
      const want = collapsed ?? !now;
      if (want === now) return s;
      return { collapsed: want ? [...s.collapsed, id] : s.collapsed.filter((x) => x !== id) };
    }),
  ungroup: (id) =>
    set((s) => {
      if (!s.groups[id]) return s;
      const notes = { ...s.notes };
      for (const n of Object.values(s.notes)) if (n.groupId === id) notes[n.id] = { ...n, groupId: null };
      const groups = { ...s.groups };
      delete groups[id];
      // Its notes take the group's place, in the same order.
      const members = membersByGroup(s).get(id) ?? [];
      const at = s.layout.indexOf(groupKey(id));
      const layout = s.layout.filter((k) => k !== groupKey(id));
      if (at >= 0) layout.splice(at, 0, ...members);
      return { notes, groups, layout, collapsed: s.collapsed.filter((x) => x !== id), closedGroups: withoutClosedGroup(s.closedGroups, id) };
    }),
  newNoteInGroup: (groupId) => {
    const id = get().newNote();
    get().moveToGroup([id], groupId);
    get().toggleCollapsed(groupId, false);
  },
  closeGroup: (groupId) => {
    const s = get();
    if (!s.groups[groupId] || s.closedGroups[groupId]) return;
    const ids = membersByGroup(s).get(groupId) ?? [];
    flushEditors(ids);
    set((current) => {
      const tabs = closeTabs(current, ids, true);
      return { ...tabs, closedGroups: { ...current.closedGroups, [groupId]: ids } };
    });
  },
  reorderGroups: (id, overId) => set((s) => {
    const keys = s.layout.filter(isGroupKey);
    const from = keys.indexOf(groupKey(id));
    const to = keys.indexOf(groupKey(overId));
    if (from < 0 || to < 0 || from === to) return s;
    const reordered = arrayMove(keys, from, to);
    let index = 0;
    const layout = s.layout.map((key) => isGroupKey(key) ? reordered[index++] : key);
    return arrange({ ...s, layout });
  }),
  reopenGroup: (groupId) => {
    const s = get();
    if (!s.groups[groupId]) return false;
    const parked = s.closedGroups[groupId];
    const members = notesInGroup(s.notes, groupId)
      .filter((note) => canReopenGroupNote(note) || (note.status === 'archived' && parked?.includes(note.id)));
    const open = new Set(s.openIds);
    const closed = members.filter((note) => !open.has(note.id));
    if (!closed.length && !parked) return false;

    // Reuse the session's close order where available. Older notes use creation order.
    const closeOrder = new Map(s.closedStack.map((id, index) => [id, index]));
    const parkedOrder = new Map(parked?.map((id, index) => [id, index]));
    closed.sort((a, b) =>
      (parkedOrder.get(a.id) ?? parkedOrder.size) - (parkedOrder.get(b.id) ?? parkedOrder.size) ||
      (closeOrder.get(a.id) ?? s.closedStack.length) - (closeOrder.get(b.id) ?? s.closedStack.length) ||
      a.createdAt - b.createdAt || a.id.localeCompare(b.id),
    );
    const reopened = new Set(closed.map((note) => note.id));
    const active = members.find((note) => note.id === s.activeId)
      ?? members.reduce<Note | undefined>((latest, note) => !latest || note.openedAt > latest.openedAt ? note : latest, undefined);
    set({
      openIds: [...s.openIds, ...reopened],
      activeId: active?.id ?? s.activeId,
      closedStack: s.closedStack.filter((id) => !reopened.has(id)),
      collapsed: s.collapsed.filter((id) => id !== groupId),
      closedGroups: parked ? withoutClosedGroup(s.closedGroups, groupId) : s.closedGroups,
      notes: active && active.id !== s.activeId ? { ...s.notes, [active.id]: { ...active, openedAt: Date.now() } } : s.notes,
    });
    return true;
  },
  addDivider: (after) => {
    const id = newId();
    set((s) => {
      const layout = [...s.layout];
      let key = after;
      if (key && s.notes[key]) {
        const g = groupOf(s.notes[key], s.groups);
        if (g) key = groupKey(g);
      }
      const at = key ? layout.indexOf(key) : -1;
      layout.splice(at < 0 ? layout.length : at + 1, 0, dividerKey(id));
      return { dividers: { ...s.dividers, [id]: { label: '' } }, layout };
    });
    return id;
  },
  setDividerLabel: (id, label) =>
    set((s) => (s.dividers[id] ? { dividers: { ...s.dividers, [id]: { label: label.trim() } } } : s)),
  removeDivider: (id) =>
    set((s) => {
      const dividers = { ...s.dividers };
      delete dividers[id];
      return { dividers, layout: s.layout.filter((k) => k !== dividerKey(id)) };
    }),
  drop: (flat, dragged, over) => {
    const s = get();
    const r = applyDrop(s, flat, dragged, over);
    if (!r) return;
    const notes = r.regroup ? { ...s.notes, [r.regroup.id]: { ...s.notes[r.regroup.id], groupId: r.regroup.groupId } } : s.notes;
    set({ openIds: r.openIds, layout: r.layout, notes });
  },
}));

// Keep the sidebar layout and tab order consistent after every change, from
// any source (actions, sync, boot). See lib/arrange.ts.
useStore.subscribe((s, prev) => {
  if (s.openIds === prev.openIds && s.notes === prev.notes && s.groups === prev.groups && s.layout === prev.layout && s.dividers === prev.dividers) return;
  const fixed = arrange(s);
  // Opening an individual member (or moving an open tab in) reveals its group.
  const parked = Object.keys(s.closedGroups);
  const members = parked.length ? membersByGroup(s) : null;
  const closedGroups = parked.filter((id) => members?.has(id)).reduce(withoutClosedGroup, s.closedGroups);
  if (fixed.openIds !== s.openIds || fixed.layout !== s.layout || closedGroups !== s.closedGroups) {
    useStore.setState({ ...fixed, closedGroups });
  }
});

// Showing a note that's folded away unfolds its group.
useStore.subscribe((s, prev) => {
  if (s.activeId === prev.activeId || !s.activeId) return;
  const g = groupOf(s.notes[s.activeId], s.groups);
  if (g && s.collapsed.includes(g)) s.toggleCollapsed(g, false);
});
