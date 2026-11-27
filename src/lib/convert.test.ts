import { describe, expect, it } from 'vitest';
import { docToText, textToDoc } from './convert';
import { firstLine } from './notes';

describe('textToDoc / docToText', () => {
  it('round-trips plain lines, including blank spacer lines', () => {
    const text = 'Chicken teriyaki\n\n\nSausage sub\n\tindented';
    expect(docToText(textToDoc(text))).toBe(text);
  });

  it('normalises CRLF', () => {
    expect(docToText(textToDoc('a\r\nb\r\n'))).toBe('a\nb');
  });

  it('keeps list markers and checkboxes', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Today' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }] }] },
        { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'three' }] }] }] },
        {
          type: 'taskList',
          content: [
            { type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'done' }] }] },
            { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'todo' }] }] },
          ],
        },
        { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'quoted' }] }] },
        { type: 'image', attrs: { src: 'att:x', alt: 'shot.png' } },
      ],
    };
    expect(docToText(doc)).toBe('Today\n- one\n3. three\n[x] done\n[ ] todo\n> quoted\n[image: shot.png]');
  });
});

describe('firstLine', () => {
  it('skips blank lines and strips list markers', () => {
    expect(firstLine('\n\n  - [ ] Buy milk\nmore')).toBe('Buy milk');
    expect(firstLine('# Heading')).toBe('Heading');
    expect(firstLine('   ')).toBe('');
  });
});
