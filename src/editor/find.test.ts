import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { richExtensions } from './extensions';
import { expandReplacement, findMatches, richFind, type FindQuery } from './find';

const q = (text: string, o: Partial<FindQuery> = {}): FindQuery => ({ text, caseSensitive: false, wholeWord: false, regex: false, ...o });

function editor(paragraphs: string[]) {
  return new Editor({
    extensions: richExtensions(() => {}),
    content: { type: 'doc', content: paragraphs.map((t) => ({ type: 'paragraph', content: t ? [{ type: 'text', text: t }] : [] })) },
  });
}

describe('findMatches', () => {
  it('finds case-insensitive matches across paragraphs', () => {
    const ed = editor(['Trim trim', 'TRIM']);
    expect(findMatches(ed.state.doc, q('trim'))).toHaveLength(3);
    expect(findMatches(ed.state.doc, q('trim', { caseSensitive: true }))).toHaveLength(1);
    ed.destroy();
  });

  it('respects whole words and regex, and maps positions to text', () => {
    const ed = editor(['cat concat cat.']);
    const whole = findMatches(ed.state.doc, q('cat', { wholeWord: true }));
    expect(whole).toHaveLength(2);
    expect(ed.state.doc.textBetween(whole[1].from, whole[1].to)).toBe('cat');
    const re = findMatches(ed.state.doc, q('#[0-9A-F]{6}', { regex: true, caseSensitive: true }));
    expect(re).toHaveLength(0);
    ed.destroy();
  });

  it('throws on an invalid regex', () => {
    const ed = editor(['x']);
    expect(() => findMatches(ed.state.doc, q('(', { regex: true }))).toThrow();
    ed.destroy();
  });
});

describe('replace', () => {
  it('expands $1 and $& only in regex mode', () => {
    expect(expandReplacement('<$1>', 'ab', ['a'], true)).toBe('<a>');
    expect(expandReplacement('$&!', 'ab', [], true)).toBe('ab!');
    expect(expandReplacement('$1', 'ab', ['a'], false)).toBe('$1');
  });

  it('replaces one and all, as a single undoable step', () => {
    const ed = editor(['red red', 'red']);
    const view = ed.view;
    expect(richFind.setQuery(view, q('red')).total).toBe(3);
    richFind.replaceOne(view, 'blue');
    expect(ed.getText({ blockSeparator: '\n' })).toBe('blue red\nred');
    expect(richFind.replaceAll(view, 'green')).toBe(2);
    expect(ed.getText({ blockSeparator: '\n' })).toBe('blue green\ngreen');
    ed.commands.undo();
    expect(ed.getText({ blockSeparator: '\n' })).toBe('blue red\nred');
    ed.destroy();
  });

  it('regex replace with groups', () => {
    const ed = editor(['2026-11-26']);
    richFind.setQuery(ed.view, q('(\\d+)-(\\d+)-(\\d+)', { regex: true }));
    richFind.replaceAll(ed.view, '$3/$2/$1');
    expect(ed.getText()).toBe('26/11/2026');
    ed.destroy();
  });
});
