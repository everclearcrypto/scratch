import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { root: string; files: { path: string; content: string }[] }[] = [];
const attachmentCalls: { root: string; folder: string; names: string[] }[] = [];

vi.mock('../persist/backend', () => ({
  backend: {
    pickFolder: async () => 'C:\\Exports',
    loadContents: async () => ({}),
    writeExport: async (root: string, files: { path: string; content: string }[]) => {
      calls.push({ root, files });
      return files.length;
    },
    exportAttachments: async (root: string, folder: string, names: string[]) => {
      attachmentCalls.push({ root, folder, names });
      return names.length;
    },
  },
}));
vi.mock('../persist/autosave', () => ({ flushAll: async () => {} }));

const { useStore } = await import('../state/store');
const { exportAllNotes } = await import('./exportAll');

const IMG = `${'d'.repeat(64)}.png`;

beforeEach(() => {
  calls.length = 0;
  attachmentCalls.length = 0;
  useStore.setState({ notes: {}, openIds: [], activeId: null, closedStack: [] });
});

describe('exportAllNotes', () => {
  it('writes readable files by status, with front matter, unique names and attachments', async () => {
    const s = useStore.getState();
    const [a, b, c, d] = s.addNotes([
      {
        title: 'Meal ideas',
        format: 'rich',
        rich: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Teriyaki' }] }, { type: 'image', attrs: { src: `att:${IMG}`, alt: 'pic' } }] },
        plain: 'Teriyaki',
      },
      { title: 'Meal ideas', format: 'plain', rich: null, plain: 'second with same title' },
      { title: 'Old', format: 'plain', rich: null, plain: 'archived text' },
      { title: 'Gone', format: 'plain', rich: null, plain: 'trashed text' },
    ]);
    s.saveToLibrary(a, { title: 'Meal ideas', tags: ['Food', 'Health'], close: false });
    s.archive([c]);
    s.trash([d]);
    void b;

    const r = await exportAllNotes();
    expect(r?.notes).toBe(3); // trash skipped
    const files = calls.flatMap((x) => x.files);
    const byPath = Object.fromEntries(files.map((f) => [f.path, f.content]));
    expect(Object.keys(byPath).some((p) => p.endsWith('/README.txt'))).toBe(true);

    const lib = byPath['Library/Meal ideas.md'];
    expect(lib).toMatch(/^---\ntitle: Meal ideas\ntags: \[Food, Health\]\ncreated: /);
    expect(lib).toContain('Teriyaki');
    expect(lib).toContain(`(../_attachments/${IMG})`);
    expect(byPath['Inbox/Meal ideas.txt']).toBe('second with same title');
    expect(byPath['Archive/Old.txt']).toBe('archived text');
    expect(files.some((f) => f.content.includes('trashed text'))).toBe(false);
    expect(attachmentCalls[0]).toMatchObject({ folder: '_attachments', names: [IMG] });
  });

  it('numbers duplicate names within a folder', async () => {
    const s = useStore.getState();
    s.addNotes([
      { title: 'Same', format: 'plain', rich: null, plain: '1' },
      { title: 'same', format: 'plain', rich: null, plain: '2' },
    ]);
    await exportAllNotes();
    const paths = calls.flatMap((x) => x.files.map((f) => f.path)).filter((p) => p.startsWith('Inbox/'));
    expect(paths.sort()).toEqual(['Inbox/Same.txt', 'Inbox/same (2).txt']);
  });
});
