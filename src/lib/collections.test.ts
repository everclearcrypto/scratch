import { describe, expect, it } from 'vitest';
import { EMPTY_FILTER, describeFilter, filterNotes, isFilterActive, tagMatches, upgradeFilter } from './collections';
import type { Note } from '../types';

const now = 1_000 * 86_400_000;
let seq = 0;
function n(p: Partial<Note>): Note {
  return {
    id: `n${seq++}`, title: p.title ?? 'x', untitledNumber: 1, format: 'rich', rich: null, plain: '', status: 'library', tags: [],
    pinned: false, color: null, createdAt: now, updatedAt: now, openedAt: now, trashedAt: null, prevStatus: null, loaded: false, ...p,
  };
}

const notes = [
  n({ title: 'Dyes', tags: ['FFXIV/Dyes', 'Reference'], hasImages: true }),
  n({ title: 'Raid plan', tags: ['FFXIV'], updatedAt: now - 10 * 86_400_000 }),
  n({ title: 'Groceries', tags: [], format: 'plain', plain: 'eggs milk' }),
  n({ title: 'Scratch idea', status: 'scratch', tags: ['FFXIV'] }),
  n({ title: 'Old', status: 'archived', tags: ['FFXIV'] }),
  n({ title: 'Deleted', status: 'trashed', tags: ['FFXIV'] }),
];
const openIds = new Set<string>();
const titles = (ns: Note[]) => ns.map((x) => x.title);

describe('smart collection filters', () => {
  it('nested tags match their parent', () => {
    expect(tagMatches('FFXIV/Dyes', 'ffxiv')).toBe(true);
    expect(tagMatches('FFXIVX', 'FFXIV')).toBe(false);
  });

  it('AND / OR tag filters', () => {
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, tags: ['FFXIV', 'Reference'] }, openIds, now))).toEqual(['Dyes']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, tags: ['Reference', 'FFXIV'], tagMode: 'or' }, openIds, now))).toEqual(['Dyes', 'Raid plan', 'Scratch idea', 'Old']);
  });

  it('includes archived notes and excludes Trash from All notes', () => {
    expect(titles(filterNotes(notes, EMPTY_FILTER, openIds, now))).toEqual(['Dyes', 'Raid plan', 'Groceries', 'Scratch idea', 'Old']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, tags: ['FFXIV'] }, openIds, now))).toEqual(['Dyes', 'Raid plan', 'Scratch idea', 'Old']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, tags: ['FFXIV'], scope: 'saved' }, openIds, now))).toEqual(['Dyes', 'Raid plan']);
  });

  it('reads collections saved by older versions as all notes', () => {
    expect(upgradeFilter({ ...EMPTY_FILTER, tags: ['FFXIV'], scope: 'library' }).scope).toBe('all');
    expect(upgradeFilter({ ...EMPTY_FILTER, scope: 'saved' }).scope).toBe('saved');
    const { statuses, ...legacy } = EMPTY_FILTER;
    expect(upgradeFilter(legacy).statuses).toEqual(statuses);
    expect(upgradeFilter({ ...legacy, statuses: [] }).statuses).toEqual([]);
  });

  it('combines workspace statuses and puts an open archived note in Archived', () => {
    const open = new Set([notes[0].id, notes[4].id, notes[5].id]);
    const activeOnly = { ...EMPTY_FILTER, statuses: ['open', 'closed'] as const };
    expect(titles(filterNotes(notes, activeOnly, open, now))).toEqual(['Dyes', 'Raid plan', 'Groceries', 'Scratch idea']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, statuses: ['open', 'archived'] }, open, now))).toEqual(['Dyes', 'Old']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, statuses: ['closed', 'archived'] }, open, now))).toEqual(['Raid plan', 'Groceries', 'Scratch idea', 'Old']);
    expect(filterNotes(notes, { ...EMPTY_FILTER, statuses: [] }, open, now)).toEqual([]);
    expect(isFilterActive(activeOnly)).toBe(true);
    expect(describeFilter(activeOnly)).toBe('Open + Closed');
  });

  it('recency, type, images, untagged and text', () => {
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, days: 7 }, openIds, now))).toEqual(['Dyes', 'Groceries', 'Scratch idea', 'Old']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, kind: 'plain' }, openIds, now))).toEqual(['Groceries']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, imagesOnly: true }, openIds, now))).toEqual(['Dyes']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, untagged: true }, openIds, now))).toEqual(['Groceries']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, text: 'MILK' }, openIds, now))).toEqual(['Groceries']);
  });

  it('describes itself in plain language', () => {
    expect(describeFilter({ ...EMPTY_FILTER, tags: ['FFXIV', 'Reference'], days: 7 })).toBe('FFXIV + Reference · last 7 days');
    expect(describeFilter(EMPTY_FILTER)).toBe('All notes');
    expect(describeFilter({ ...EMPTY_FILTER, scope: 'saved' })).toBe('saved to Library only');
  });
});
