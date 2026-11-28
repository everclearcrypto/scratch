import { describe, expect, it } from 'vitest';
import { EMPTY_FILTER, describeFilter, filterNotes, tagMatches, upgradeFilter } from './collections';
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
const titles = (ns: Note[]) => ns.map((x) => x.title);

describe('smart collection filters', () => {
  it('nested tags match their parent', () => {
    expect(tagMatches('FFXIV/Dyes', 'ffxiv')).toBe(true);
    expect(tagMatches('FFXIVX', 'FFXIV')).toBe(false);
  });

  it('AND / OR tag filters', () => {
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, tags: ['FFXIV', 'Reference'] }, now))).toEqual(['Dyes']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, tags: ['Reference', 'FFXIV'], tagMode: 'or' }, now))).toEqual(['Dyes', 'Raid plan', 'Scratch idea', 'Old']);
  });

  it('includes archived notes and excludes Trash from All notes', () => {
    expect(titles(filterNotes(notes, EMPTY_FILTER, now))).toEqual(['Dyes', 'Raid plan', 'Groceries', 'Scratch idea', 'Old']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, tags: ['FFXIV'] }, now))).toEqual(['Dyes', 'Raid plan', 'Scratch idea', 'Old']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, tags: ['FFXIV'], scope: 'saved' }, now))).toEqual(['Dyes', 'Raid plan']);
  });

  it('reads collections saved by older versions as all notes', () => {
    expect(upgradeFilter({ ...EMPTY_FILTER, tags: ['FFXIV'], scope: 'library' }).scope).toBe('all');
    expect(upgradeFilter({ ...EMPTY_FILTER, scope: 'saved' }).scope).toBe('saved');
  });

  it('recency, type, images, untagged and text', () => {
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, days: 7 }, now))).toEqual(['Dyes', 'Groceries', 'Scratch idea', 'Old']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, kind: 'plain' }, now))).toEqual(['Groceries']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, imagesOnly: true }, now))).toEqual(['Dyes']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, untagged: true }, now))).toEqual(['Groceries']);
    expect(titles(filterNotes(notes, { ...EMPTY_FILTER, text: 'MILK' }, now))).toEqual(['Groceries']);
  });

  it('describes itself in plain language', () => {
    expect(describeFilter({ ...EMPTY_FILTER, tags: ['FFXIV', 'Reference'], days: 7 })).toBe('FFXIV + Reference · last 7 days');
    expect(describeFilter(EMPTY_FILTER)).toBe('All notes');
    expect(describeFilter({ ...EMPTY_FILTER, scope: 'saved' })).toBe('saved to Library only');
  });
});
