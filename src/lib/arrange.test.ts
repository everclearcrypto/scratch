import { describe, expect, it } from 'vitest';
import type { Note, NoteGroup } from '../types';
import { applyDrop, arrange, type ArrangeInput } from './arrange';

const note = (id: string, extra: Partial<Note> = {}): Note => ({
  id,
  title: id,
  untitledNumber: 1,
  format: 'plain',
  rich: null,
  plain: id,
  status: 'scratch',
  tags: [],
  pinned: false,
  color: null,
  createdAt: 0,
  updatedAt: 0,
  openedAt: 0,
  trashedAt: null,
  prevStatus: null,
  loaded: true,
  ...extra,
});

const E: NoteGroup = { id: 'E', name: 'Projects', color: 'teal' };
const F: NoteGroup = { id: 'F', name: 'Final Fantasy XIV', color: 'violet' };

function state(open: string[], grouped: Record<string, string>, layout: string[] = [], extra: Partial<ArrangeInput> = {}): ArrangeInput {
  const notes: Record<string, Note> = {};
  for (const id of open) notes[id] = note(id, { groupId: grouped[id] ?? null });
  return { openIds: open, notes, groups: { E }, layout, dividers: {}, ...extra };
}

describe('arrange', () => {
  it('builds a layout from tab order, keeping each group together', () => {
    const r = arrange(state(['a', 'e1', 'b', 'e2'], { e1: 'E', e2: 'E' }));
    expect(r.layout).toEqual(['a', 'g:E', 'b']);
    expect(r.openIds).toEqual(['a', 'e1', 'e2', 'b']);
  });

  it('returns the same arrays when nothing changes', () => {
    const s = state(['a', 'e1', 'e2', 'b'], { e1: 'E', e2: 'E' }, ['a', 'g:E', 'b']);
    const r = arrange(s);
    expect(r.layout).toBe(s.layout);
    expect(r.openIds).toBe(s.openIds);
  });

  it('puts a new note at the end and a reopened group member back in its group', () => {
    const s = state(['e1', 'a', 'n'], { e1: 'E' }, ['g:E', 'a']);
    expect(arrange(s).layout).toEqual(['g:E', 'a', 'n']);
    const back = state(['e1', 'a', 'e2'], { e1: 'E', e2: 'E' }, ['g:E', 'a']);
    expect(arrange(back)).toEqual({ layout: ['g:E', 'a'], openIds: ['e1', 'e2', 'a'] });
  });

  it('remembers where a group was while none of its notes are open', () => {
    const s = state(['a', 'b'], {}, ['a', 'g:E', 'b']);
    expect(arrange(s).layout).toEqual(['a', 'g:E', 'b']);
    const reopened = state(['a', 'b', 'e1'], { e1: 'E' }, ['a', 'g:E', 'b']);
    expect(arrange(reopened).openIds).toEqual(['a', 'e1', 'b']);
  });

  it('adds a group that has no open notes or previous position', () => {
    const s = state(['a'], {}, ['a'], { groups: { E, F } });
    expect(arrange(s)).toEqual({ layout: ['a', 'g:E', 'g:F'], openIds: ['a'] });
  });

  it('drops closed notes and deleted groups; their notes become loose', () => {
    const s = state(['e1', 'a'], { e1: 'E' }, ['g:E', 'gone', 'a', 'd:x', 'd:missing'], { dividers: { x: { label: '' } } });
    s.groups = {};
    expect(arrange(s).layout).toEqual(['e1', 'a', 'd:x']);
  });

  it('keeps pinned notes first and outside groups', () => {
    const s = state(['e1', 'p'], { e1: 'E', p: 'E' }, ['g:E']);
    s.notes.p.pinned = true;
    const r = arrange(s);
    expect(r.openIds).toEqual(['p', 'e1']);
    expect(r.layout).toEqual(['g:E']);
  });

  it('slots a duplicate in right after its original', () => {
    const s = state(['a', 'a2', 'b'], {}, ['a', 'd:x', 'b'], { groups: {}, dividers: { x: { label: '' } } });
    expect(arrange(s).layout).toEqual(['a', 'a2', 'd:x', 'b']);
  });
});

describe('applyDrop', () => {
  // Sidebar: [a] [Projects: e1 e2] [divider] [b]
  const base = () => ({
    ...state(['a', 'e1', 'e2', 'b'], { e1: 'E', e2: 'E' }, ['a', 'g:E', 'd:x', 'b'], { dividers: { x: { label: 'Later' } } }),
    collapsed: [] as string[],
  });
  const flat = ['a', 'g:E', 'e1', 'e2', 'd:x', 'b'];

  it('dropping onto a group member joins the group', () => {
    const r = applyDrop(base(), flat, 'b', 'e2')!;
    expect(r.regroup).toEqual({ id: 'b', groupId: 'E' });
    expect(r.layout).toEqual(['a', 'g:E', 'd:x']);
    expect(r.openIds).toEqual(['a', 'e1', 'b', 'e2']);
  });

  it('dropping just under a header (moving down) joins at the top', () => {
    const r = applyDrop(base(), flat, 'a', 'g:E')!;
    expect(r.regroup).toEqual({ id: 'a', groupId: 'E' });
    expect(r.openIds).toEqual(['a', 'e1', 'e2', 'b']);
    expect(r.layout).toEqual(['g:E', 'd:x', 'b']);
  });

  it('dragging a member above its header takes it out of the group', () => {
    const r = applyDrop(base(), flat, 'e1', 'g:E')!;
    expect(r.regroup).toEqual({ id: 'e1', groupId: null });
    expect(r.layout).toEqual(['a', 'e1', 'g:E', 'd:x', 'b']);
  });

  it('dragging a member onto a loose note leaves the group', () => {
    const r = applyDrop(base(), flat, 'e2', 'b')!;
    expect(r.regroup).toEqual({ id: 'e2', groupId: null });
    expect(r.layout).toEqual(['a', 'g:E', 'd:x', 'b', 'e2']);
  });

  it('reorders inside a group', () => {
    const r = applyDrop(base(), flat, 'e2', 'e1')!;
    expect(r.regroup).toBeNull();
    expect(r.openIds).toEqual(['a', 'e2', 'e1', 'b']);
  });

  it('moves a whole group (its notes hidden while dragging)', () => {
    const r = applyDrop(base(), ['a', 'g:E', 'd:x', 'b'], 'g:E', 'b')!;
    expect(r.layout).toEqual(['a', 'd:x', 'b', 'g:E']);
    expect(r.openIds).toEqual(['a', 'b', 'e1', 'e2']);
  });

  it('a group dropped inside another group lands after it', () => {
    const s = { ...state(['e1', 'e2', 'f1'], { e1: 'E', e2: 'E', f1: 'F' }, ['g:E', 'g:F'], { groups: { E, F } }), collapsed: [] };
    const r = applyDrop(s, ['g:E', 'e1', 'e2', 'g:F'], 'g:F', 'e2')!;
    expect(r.layout).toEqual(['g:E', 'g:F']);
  });

  it('moves dividers', () => {
    const r = applyDrop(base(), flat, 'd:x', 'a')!;
    expect(r.layout).toEqual(['d:x', 'a', 'g:E', 'b']);
  });

  it('tab bar drags keep dividers in place between visible groups and tabs', () => {
    const s = { ...state(['a', 'e1', 'b', 'c'], { e1: 'E' }, ['a', 'g:E', 'g:F', 'd:x', 'b', 'c'], { groups: { E, F }, dividers: { x: { label: '' } } }), collapsed: [] };
    const r = applyDrop(s, ['a', 'g:E', 'e1', 'g:F', 'b', 'c'], 'c', 'a')!;
    expect(r.layout).toEqual(['c', 'a', 'g:E', 'g:F', 'd:x', 'b']);
    expect(r.regroup).toBeNull();
  });

  it('moves an empty group and accepts a note dropped on it from either side', () => {
    const s = { ...state(['a', 'b'], {}, ['a', 'g:E', 'b']), collapsed: [] };
    const visible = ['a', 'g:E', 'b'];
    expect(applyDrop(s, visible, 'g:E', 'b')?.layout).toEqual(['a', 'b', 'g:E']);
    expect(applyDrop(s, visible, 'a', 'g:E')?.regroup).toEqual({ id: 'a', groupId: 'E' });
    expect(applyDrop(s, visible, 'b', 'g:E')?.regroup).toEqual({ id: 'b', groupId: 'E' });
  });

  it('a collapsed group is a single block: dropping on its header stays loose', () => {
    const s = { ...base(), collapsed: ['E'] };
    const r = applyDrop(s, ['a', 'g:E', 'd:x', 'b'], 'a', 'g:E')!;
    expect(r.regroup).toBeNull();
    expect(r.layout).toEqual(['g:E', 'a', 'd:x', 'b']);
  });

  it('pinned notes only reorder among themselves', () => {
    const s = base();
    s.openIds = ['p', 'q', ...s.openIds];
    s.notes.p = note('p', { pinned: true });
    s.notes.q = note('q', { pinned: true });
    const r = applyDrop(s, ['p', 'q', ...flat], 'q', 'p')!;
    expect(r.openIds.slice(0, 2)).toEqual(['q', 'p']);
    expect(r.regroup).toBeNull();
  });
});
