import type { Note } from '../types';
import { hasImage, haystack } from './notes';

export const NOTE_LIST_STATUSES = [
  { id: 'open', label: 'Open' },
  { id: 'closed', label: 'Closed' },
  { id: 'archived', label: 'Archived' },
] as const;
type NoteListStatus = typeof NOTE_LIST_STATUSES[number]['id'];
const ALL_STATUSES = NOTE_LIST_STATUSES.map(({ id }) => id);

/** What a Library filter (or a saved Smart Collection) selects. */
export interface NoteFilter {
  text: string;
  tags: string[];
  tagMode: 'and' | 'or';
  kind: 'all' | 'rich' | 'plain';
  imagesOnly: boolean;
  untagged: boolean;
  /** Edited within this many days (0 = any time). */
  days: number;
  /** Archived is a separate category, even when an archived note has an open tab. */
  statuses: readonly NoteListStatus[];
  /** 'all' = every note outside Trash; 'saved' = only notes saved to the Library.
   *  Older collections said 'library' for what was then the default: read as 'all'. */
  scope: 'saved' | 'all';
}

export const EMPTY_FILTER: NoteFilter = { text: '', tags: [], tagMode: 'and', kind: 'all', imagesOnly: false, untagged: false, days: 0, scope: 'all', statuses: ALL_STATUSES };

export interface SmartCollection {
  id: string;
  name: string;
  filter: NoteFilter;
}

/** "FFXIV" matches "FFXIV" and nested tags like "FFXIV/Dyes". */
export function tagMatches(noteTag: string, wanted: string): boolean {
  const t = noteTag.toLowerCase();
  const w = wanted.toLowerCase();
  return t === w || t.startsWith(`${w}/`);
}

export function isFilterActive(f: NoteFilter): boolean {
  return !!(f.text.trim() || f.tags.length || f.kind !== 'all' || f.imagesOnly || f.untagged || f.days || f.scope === 'saved' || f.statuses.length !== ALL_STATUSES.length);
}

export const isLibraryNote = (note: Note) => note.status !== 'trashed';

/** Notes selected by a filter, from all notes (status scope applied here). */
export function filterNotes(notes: Note[], f: NoteFilter, openIds: ReadonlySet<string>, now = Date.now()): Note[] {
  const needle = f.text.trim().toLowerCase();
  const since = f.days ? now - f.days * 86_400_000 : 0;
  return notes.filter((n) => {
    if (f.scope === 'saved' ? n.status !== 'library' : !isLibraryNote(n)) return false;
    const status = n.status === 'archived' ? 'archived' : openIds.has(n.id) ? 'open' : 'closed';
    if (!f.statuses.includes(status)) return false;
    if (since && n.updatedAt < since) return false;
    if (f.kind !== 'all' && n.format !== f.kind) return false;
    if (f.imagesOnly && !(n.loaded ? hasImage(n.rich) : n.hasImages)) return false;
    if (f.untagged && n.tags.length) return false;
    if (f.tags.length) {
      const has = (w: string) => n.tags.some((t) => tagMatches(t, w));
      if (f.tagMode === 'and' ? !f.tags.every(has) : !f.tags.some(has)) return false;
    }
    if (needle && !haystack(n).includes(needle)) return false;
    return true;
  });
}

/** Plain-language summary for a collection ("FFXIV + Reference · last 7 days"). */
export function describeFilter(f: NoteFilter): string {
  const parts: string[] = [];
  if (f.tags.length) parts.push(f.tags.join(f.tagMode === 'and' ? ' + ' : ' or '));
  if (f.untagged) parts.push('untagged');
  if (f.text.trim()) parts.push(`“${f.text.trim()}”`);
  if (f.kind !== 'all') parts.push(f.kind === 'rich' ? 'rich text' : 'plain text');
  if (f.imagesOnly) parts.push('with images');
  if (f.days) parts.push(f.days === 1 ? 'last 24 hours' : `last ${f.days} days`);
  if (f.scope === 'saved') parts.push('saved to Library only');
  if (f.statuses.length !== ALL_STATUSES.length) {
    parts.push(NOTE_LIST_STATUSES.filter(({ id }) => f.statuses.includes(id)).map(({ label }) => label).join(' + ') || 'No statuses selected');
  }
  return parts.join(' · ') || 'All notes';
}

/** Filters saved by older versions: 'library' was the default then and meant
 *  "saved notes only", which hid everything for people who never press Ctrl+S. */
export function upgradeFilter(f: Omit<NoteFilter, 'scope' | 'statuses'> & { scope?: string; statuses?: readonly NoteListStatus[] }): NoteFilter {
  const { statuses } = f;
  return {
    ...EMPTY_FILTER,
    ...f,
    scope: f.scope === 'saved' ? 'saved' : 'all',
    statuses: Array.isArray(statuses) ? ALL_STATUSES.filter((id) => statuses.includes(id)) : ALL_STATUSES,
  };
}
