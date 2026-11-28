import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from './store';

const s = () => useStore.getState();

beforeEach(() => {
  useStore.setState({ notes: {}, openIds: [], activeId: null, closedStack: [], groups: {}, layout: [], dividers: {}, collapsed: [] });
});

describe('note lifecycle', () => {
  it('discards an untouched empty scratchpad on close', () => {
    const id = s().newNote('plain');
    s().close(id);
    expect(s().notes[id]).toBeUndefined();
    expect(s().closedStack).not.toContain(id);
  });

  it('keeps a scratchpad with content when closed, and can reopen it', () => {
    const id = s().newNote('plain');
    s().updatePlain(id, 'remember this');
    s().close(id);
    expect(s().notes[id]?.plain).toBe('remember this');
    expect(s().openIds).not.toContain(id);
    s().reopenClosed();
    expect(s().openIds).toContain(id);
    expect(s().activeId).toBe(id);
  });

  it('keeps a renamed note even if it has no text', () => {
    const id = s().newNote('plain');
    s().rename(id, 'Later');
    s().close(id);
    expect(s().notes[id]).toBeDefined();
  });

  it('never discards a note whose content is not loaded', () => {
    const id = s().newNote('plain');
    useStore.setState((st) => ({ notes: { ...st.notes, [id]: { ...st.notes[id], plain: '', loaded: false } } }));
    s().close(id);
    expect(s().notes[id]).toBeDefined();
  });

  it('activates the neighbour to the right after closing the active tab', () => {
    const a = s().newNote('plain');
    const b = s().newNote('plain');
    const c = s().newNote('plain');
    [a, b, c].forEach((id) => s().updatePlain(id, id));
    s().activate(b);
    s().close(b);
    expect(s().activeId).toBe(c);
  });

  it('close-others leaves pinned tabs open', () => {
    const a = s().newNote('plain');
    const b = s().newNote('plain');
    const c = s().newNote('plain');
    [a, b, c].forEach((id) => s().updatePlain(id, 'x'));
    s().togglePin(a);
    s().closeMany([a, c].filter((id) => !s().notes[id].pinned));
    expect(s().openIds).toEqual([a, b]);
  });

  it('pinned tabs stay at the front when reordering', () => {
    const a = s().newNote('plain');
    const b = s().newNote('plain');
    s().togglePin(b);
    expect(s().openIds).toEqual([b, a]);
    s().reorder(a, b);
    expect(s().openIds).toEqual([b, a]);
  });

  it('numbers untitled notes by the lowest free number', () => {
    const a = s().newNote('plain');
    s().newNote('plain');
    s().close(a);
    const c = s().newNote('plain');
    expect(s().notes[c].untitledNumber).toBe(1);
  });

  it('trash closes the tab, remembers where it came from, and restores there', () => {
    const id = s().newNote('plain');
    s().updatePlain(id, 'x');
    s().saveToLibrary(id, { title: 'Kept', tags: ['FFXIV', ' ffxiv ', 'Reference'], close: false });
    expect(s().notes[id].tags).toEqual(['FFXIV', 'Reference']);
    s().trash([id]);
    expect(s().openIds).not.toContain(id);
    expect(s().closedStack).not.toContain(id);
    expect(s().notes[id]).toMatchObject({ status: 'trashed', prevStatus: 'library' });
    s().restore([id]);
    expect(s().notes[id]).toMatchObject({ status: 'library', prevStatus: null, trashedAt: null, tags: ['FFXIV', 'Reference'] });
  });

  it('archive keeps tags and its Undo puts the note back in its tab', () => {
    const id = s().newNote('plain');
    s().updatePlain(id, 'x');
    s().setTags(id, ['A']);
    s().archive([id]);
    expect(s().notes[id].status).toBe('archived');
    s().toast?.action?.run();
    expect(s().notes[id].status).toBe('scratch');
    expect(s().openIds).toContain(id);
    expect(s().notes[id].tags).toEqual(['A']);
  });

  it('save & close keeps the note in the library, not the closed-scratchpad list', () => {
    const id = s().newNote('plain');
    s().updatePlain(id, 'x');
    s().saveToLibrary(id, { title: null, tags: [], close: true });
    expect(s().openIds).not.toContain(id);
    expect(s().notes[id].status).toBe('library');
  });

  it('delete forever removes the note everywhere', () => {
    const id = s().newNote('plain');
    s().updatePlain(id, 'x');
    s().trash([id]);
    s().deleteForever([id]);
    expect(s().notes[id]).toBeUndefined();
  });

  it('renaming a tag updates every note and merges duplicates', () => {
    const a = s().newNote('plain');
    s().setTags(a, ['Gaming', 'FFXIV']);
    s().renameTagLocal('gaming', 'FFXIV');
    expect(s().notes[a].tags).toEqual(['FFXIV']);
    s().deleteTagLocal('ffxiv');
    expect(s().notes[a].tags).toEqual([]);
  });

  it('loads a workspace and drops ids of notes that no longer exist', () => {
    const id = s().newNote('plain');
    const note = s().notes[id];
    s().load([note], { openIds: ['gone', id], activeId: 'gone', closedStack: ['gone'] });
    expect(s().openIds).toEqual([id]);
    expect(s().activeId).toBe(id);
    expect(s().closedStack).toEqual([]);
  });
});

describe('groups', () => {
  const open = (...texts: string[]) =>
    texts.map((t) => {
      const id = s().newNote('plain');
      s().updatePlain(id, t);
      return id;
    });

  it('creates a group where its first note was, with its own colour', () => {
    const [a, b, c] = open('a', 'b', 'c');
    const g = s().createGroup('Projects', [b, c]);
    expect(s().layout).toEqual([a, `g:${g}`]);
    expect(s().groups[g].color).toBe('teal');
    const g2 = s().createGroup('FFXIV', [a]);
    expect(s().groups[g2].color).not.toBe('teal');
    expect(s().openIds).toEqual([a, b, c]);
  });

  it('moves notes in and out; leaving puts the note right after the group', () => {
    const [a, b, c] = open('a', 'b', 'c');
    const g = s().createGroup('G', [a]);
    s().moveToGroup([c], g);
    expect(s().openIds).toEqual([a, c, b]);
    s().moveToGroup([a], null);
    expect(s().layout).toEqual([`g:${g}`, a, b]);
    expect(s().notes[a].groupId).toBeNull();
  });

  it('ungroup leaves every note (open or closed) loose and in place', () => {
    const [a, b, c] = open('a', 'b', 'c');
    const g = s().createGroup('G', [b, c]);
    s().close(c);
    s().ungroup(g);
    expect(s().groups[g]).toBeUndefined();
    expect(s().notes[c].groupId).toBeNull();
    expect(s().layout).toEqual([a, b]);
  });

  it('showing a note in a folded group unfolds it', () => {
    const [a, b] = open('a', 'b');
    const g = s().createGroup('G', [a]);
    s().toggleCollapsed(g, true);
    s().activate(b);
    expect(s().collapsed).toContain(g);
    s().activate(a);
    expect(s().collapsed).not.toContain(g);
  });

  it('dividers go after the item (after the group for a grouped note)', () => {
    const [a, b] = open('a', 'b');
    const g = s().createGroup('G', [a]);
    const d = s().addDivider(a);
    expect(s().layout).toEqual([`g:${g}`, `d:${d}`, b]);
    s().removeDivider(d);
    expect(s().layout).toEqual([`g:${g}`, b]);
  });
});
