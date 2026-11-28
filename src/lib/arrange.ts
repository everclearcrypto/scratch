import type { Note, NoteGroup } from '../types';

// Sidebar groups and dividers.
//
// The sidebar's open list is a sequence of top-level items (`layout`):
//   "g:<id>"  a group (its open notes are drawn inside it)
//   "d:<id>"  a divider
//   "<id>"    a loose note
// Pinned notes always come first and are never drawn inside a group.
//
// `openIds` (the tab order) is kept equal to the flattened layout, so a
// group's tabs sit together in the tab bar too. Every store change runs
// `arrange`, which repairs both: closed notes drop out, new or reopened notes
// are slotted in next to their neighbour in `openIds`, and a group's members
// always stay together.

export const GROUP_PREFIX = 'g:';
export const DIVIDER_PREFIX = 'd:';
export const groupKey = (id: string) => GROUP_PREFIX + id;
export const dividerKey = (id: string) => DIVIDER_PREFIX + id;
export const isGroupKey = (k: string) => k.startsWith(GROUP_PREFIX);
export const isDividerKey = (k: string) => k.startsWith(DIVIDER_PREFIX);
export const keyId = (k: string) => k.slice(2);

export interface Divider {
  label: string;
}

export interface ArrangeInput {
  openIds: string[];
  notes: Record<string, Note>;
  groups: Record<string, NoteGroup>;
  layout: string[];
  dividers: Record<string, Divider>;
}

/** The group a note is drawn in, or null (loose, pinned, or its group is gone). */
export function groupOf(n: Note | undefined, groups: Record<string, NoteGroup>): string | null {
  return n && !n.pinned && n.groupId && groups[n.groupId] ? n.groupId : null;
}

export function notesInGroup(notes: Record<string, Note>, groupId: string): Note[] {
  return Object.values(notes).filter((note) => note.groupId === groupId);
}

export function canReopenGroupNote(note: Note): boolean {
  return note.status === 'scratch' || note.status === 'library';
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Open notes of each group, in tab order. */
export function membersByGroup(s: Pick<ArrangeInput, 'openIds' | 'notes' | 'groups'>): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const id of s.openIds) {
    const g = groupOf(s.notes[id], s.groups);
    if (g) m.set(g, [...(m.get(g) ?? []), id]);
  }
  return m;
}

/**
 * Repair layout and tab order (see top of file). Returns the same arrays when
 * nothing needed changing, so callers can skip a store update.
 */
export function arrange(s: ArrangeInput): { openIds: string[]; layout: string[] } {
  const open = [...new Set(s.openIds)].filter((id) => s.notes[id]);
  const pinned = open.filter((id) => s.notes[id].pinned);
  const rest = open.filter((id) => !s.notes[id].pinned);
  const restSet = new Set(rest);
  const itemOf = (id: string) => {
    const g = groupOf(s.notes[id], s.groups);
    return g ? groupKey(g) : id;
  };

  // Keep what still exists. Groups keep their place even with no open notes,
  // so a reopened note lands back where its group was.
  const layout: string[] = [];
  const placed = new Set<string>();
  for (const k of s.layout) {
    if (placed.has(k)) continue;
    const keep = isGroupKey(k) ? !!s.groups[keyId(k)] : isDividerKey(k) ? !!s.dividers[keyId(k)] : restSet.has(k) && itemOf(k) === k;
    if (!keep) continue;
    layout.push(k);
    placed.add(k);
  }

  // Slot in anything new next to its neighbour in tab order.
  rest.forEach((id, i) => {
    const key = itemOf(id);
    if (placed.has(key)) return;
    const after = rest.slice(i + 1).find((x) => placed.has(itemOf(x)));
    if (after === undefined) layout.push(key);
    else {
      const before = rest.slice(0, i).reverse().find((x) => placed.has(itemOf(x)));
      if (before !== undefined) layout.splice(layout.indexOf(itemOf(before)) + 1, 0, key);
      else layout.splice(layout.indexOf(itemOf(after)), 0, key);
    }
    placed.add(key);
  });
  // Groups without open notes still need a position on this PC.
  for (const id of Object.keys(s.groups)) {
    const key = groupKey(id);
    if (!placed.has(key)) layout.push(key);
  }

  const members = membersByGroup({ openIds: rest, notes: s.notes, groups: s.groups });
  const openIds = [...pinned, ...layout.flatMap((k) => (isGroupKey(k) ? (members.get(keyId(k)) ?? []) : isDividerKey(k) ? [] : [k]))];
  return {
    openIds: sameList(openIds, s.openIds) ? s.openIds : openIds,
    layout: sameList(layout, s.layout) ? s.layout : layout,
  };
}

export function arrayMove<T>(list: T[], from: number, to: number): T[] {
  const out = [...list];
  out.splice(to, 0, out.splice(from, 1)[0]);
  return out;
}

export interface DropResult {
  openIds: string[];
  layout: string[];
  /** The dragged note joined or left a group. */
  regroup: { id: string; groupId: string | null } | null;
}

/** The destination group for a dragged note, if any. */
export function dropGroup(s: ArrangeInput & { collapsed: string[] }, flat: string[], dragged: string, over: string): string | null {
  const note = s.notes[dragged];
  if (!note || note.pinned) return null;
  if (!isGroupKey(over)) return groupOf(s.notes[over], s.groups);
  const id = keyId(over);
  if (!s.groups[id]) return null;
  const hasOpenNotes = s.openIds.some((key) => groupOf(s.notes[key], s.groups) === id);
  if (!hasOpenNotes || (flat.indexOf(dragged) < flat.indexOf(over) && !s.collapsed.includes(id))) return id;
  return null;
}

/**
 * A drag in the sidebar or tab bar. `flat` is what was on screen, in order:
 * the sidebar passes pinned notes, group headers ("g:…"), member notes,
 * loose notes and dividers ("d:…"); the tab bar omits dividers.
 * Dropping onto a note in a group, an empty group, or just below an
 * expanded group's header joins that group.
 */
export function applyDrop(s: ArrangeInput & { collapsed: string[] }, flat: string[], dragged: string, over: string): DropResult | null {
  const from = flat.indexOf(dragged);
  const to = flat.indexOf(over);
  if (from < 0 || to < 0 || from === to) return null;
  const moved = arrayMove(flat, from, to);
  const isNote = (k: string) => !isGroupKey(k) && !isDividerKey(k) && !!s.notes[k];

  const target = dropGroup(s, flat, dragged, over);
  const groupNow = (id: string) => (id === dragged ? target : groupOf(s.notes[id], s.groups));
  const itemOf = (k: string) => {
    if (!isNote(k)) return k;
    const g = groupNow(k);
    return g ? groupKey(g) : k;
  };

  // Top-level order as it now appears on screen.
  const visible: string[] = [];
  for (const k of moved) {
    if (isNote(k) && s.notes[k].pinned) continue;
    const key = itemOf(k);
    if (!visible.includes(key)) visible.push(key);
  }
  // Items that weren't on screen (such as dividers in the tab bar) stay
  // after whatever preceded them before.
  const draggedKey = itemOf(dragged);
  const anchored = new Map<string, string[]>();
  let anchor = '';
  for (const k of s.layout) {
    if (k === dragged) continue;
    if (visible.includes(k)) {
      if (k !== draggedKey) anchor = k;
      continue;
    }
    anchored.set(anchor, [...(anchored.get(anchor) ?? []), k]);
  }
  const layout = [...(anchored.get('') ?? []), ...visible.flatMap((k) => [k, ...(anchored.get(k) ?? [])])];

  // Members: in on-screen order when all of them were shown, otherwise as before.
  const oldMembers = membersByGroup(s);
  const pos = new Map(moved.map((k, i) => [k, i]));
  const membersOf = (g: string) => {
    const base = (oldMembers.get(g) ?? []).filter((id) => id !== dragged);
    const all = target === g && isNote(dragged) && !s.notes[dragged].pinned ? [...base, dragged] : base;
    return all.every((id) => pos.has(id)) ? [...all].sort((a, b) => pos.get(a)! - pos.get(b)!) : all;
  };
  const pinned = s.openIds.filter((id) => s.notes[id]?.pinned);
  const order = pinned.includes(dragged) ? moved.filter((k) => pinned.includes(k)) : pinned;
  const openIds = [
    ...order,
    ...layout.flatMap((k) => (isGroupKey(k) ? membersOf(keyId(k)) : isDividerKey(k) || !s.notes[k] || s.notes[k].pinned ? [] : [k])),
  ];

  const before = isNote(dragged) ? groupOf(s.notes[dragged], s.groups) : null;
  const regroup = isNote(dragged) && !s.notes[dragged].pinned && before !== target ? { id: dragged, groupId: target } : null;
  const notes = regroup ? { ...s.notes, [dragged]: { ...s.notes[dragged], groupId: target } } : s.notes;
  const fixed = arrange({ ...s, notes, openIds, layout });
  return { ...fixed, regroup };
}
