import { describe, expect, it } from 'vitest';
import { buildExport, draftFromText } from './exporters';
import type { Note } from '../types';

const IMG = `att:${'a'.repeat(64)}.png`;

function richNote(rich: Note['rich']): Note {
  return {
    id: 'n1', title: 'Moonlit set', untitledNumber: 1, format: 'rich', rich, plain: '', status: 'scratch', tags: [],
    pinned: false, color: null, createdAt: 0, updatedAt: 0, openedAt: 0, trashedAt: null, prevStatus: null, loaded: true,
  };
}

describe('buildExport', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Dyes' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Body ' }, { type: 'text', text: '#2B2D42', marks: [{ type: 'bold' }] }] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'apply' }] }] }] },
      { type: 'image', attrs: { src: IMG, alt: 'shot' } },
    ],
  };

  it('produces markdown with formatting and attachment tokens', () => {
    const out = buildExport(richNote(doc));
    expect(out.defaultExt).toBe('md');
    expect(out.md).toContain('## Dyes');
    expect(out.md).toContain('**#2B2D42**');
    expect(out.md).toMatch(/- \[x\] apply/);
    expect(out.md).toContain(`(${IMG})`);
    expect(out.attachments).toEqual([`${'a'.repeat(64)}.png`]);
  });

  it('produces a standalone html page with att tokens for images', () => {
    const out = buildExport(richNote(doc));
    expect(out.html).toMatch(/^<!doctype html>/);
    expect(out.html).toContain('<title>Moonlit set</title>');
    expect(out.html).toContain(`src="${IMG}"`);
    expect(out.html).not.toContain('att.localhost');
  });

  it('produces readable plain text', () => {
    expect(buildExport(richNote(doc)).txt).toBe('Dyes\nBody #2B2D42\n[x] apply\n[image: shot]');
  });

  it('defaults simple rich notes to .txt', () => {
    const simple = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Sausage sub' }] }] };
    expect(buildExport(richNote(simple)).defaultExt).toBe('txt');
  });
});

describe('draftFromText', () => {
  it('parses markdown files into rich documents', () => {
    const d = draftFromText('Plan', '# Title\n\n- one\n- two', 'rich', 'md');
    expect(d.rich?.content?.[0]?.type).toBe('heading');
    expect(d.plain).toContain('- one');
  });

  it('keeps .txt content literal', () => {
    const d = draftFromText('x', '# not a heading', 'rich', 'txt');
    expect(d.rich?.content?.[0]?.type).toBe('paragraph');
    expect(d.plain).toBe('# not a heading');
  });
});
