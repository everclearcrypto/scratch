import type { JSONContent } from '@tiptap/react';
import type { Note } from '../types';

const LIST_PREFIX = /^(?:[-*+•]|\d+[.)]|#{1,6}|>|\[[ xX]\])\s+/;

/** First meaningful line, used as the automatic title. Never alters content. */
export function firstLine(text: string): string {
  for (const raw of text.split('\n')) {
    let line = raw.trim();
    // Strip stacked markers such as "- [ ] ".
    for (let prev = ''; prev !== line; ) {
      prev = line;
      line = line.replace(LIST_PREFIX, '').trim();
    }
    if (line) return line.length > 80 ? `${line.slice(0, 80)}…` : line;
  }
  return '';
}

export function displayTitle(n: Note): string {
  if (n.title) return n.title;
  const auto = firstLine(n.plain);
  if (auto) return auto;
  if (hasImage(n.rich)) return 'Image note';
  return n.untitledNumber > 1 ? `Untitled ${n.untitledNumber}` : 'Untitled';
}

export function hasImage(doc: JSONContent | null | undefined): boolean {
  if (!doc) return false;
  if (doc.type === 'image') return true;
  return (doc.content ?? []).some(hasImage);
}

/** Empty, untouched scratchpads may be discarded on close; anything else is kept. */
export function isEffectivelyEmpty(n: Note): boolean {
  const blocks = n.format === 'rich' ? n.rich?.content ?? [] : [];
  const blankDocument = blocks.length === 0 || (
    blocks.length === 1 && blocks[0].type === 'paragraph' && !blocks[0].content?.length
  );
  return n.plain.trim() === '' && blankDocument && n.title === null && n.tags.length === 0;
}

export function wordCount(text: string): number {
  const m = text.match(/[\p{L}\p{N}'’_-]+/gu);
  return m ? m.length : 0;
}

export function newId(): string {
  return crypto.randomUUID();
}

const haystacks = new WeakMap<Note, string>();
/**
 * Lower-cased title + text + tags for quick filtering, computed once per note
 * version (notes are immutable objects in the store, so the cache is exact).
 */
export function haystack(n: Note): string {
  let h = haystacks.get(n);
  if (h === undefined) {
    h = `${displayTitle(n)}\n${n.plain}\n${n.tags.join(' ')}`.toLowerCase();
    haystacks.set(n, h);
  }
  return h;
}

/** Line numbers shown for this note: its own choice, else the setting for its kind. */
export function showsLineNumbers(n: Pick<Note, 'format' | 'lineNumbers'> | undefined, s: { lineNumbers: boolean; lineNumbersRich: boolean }): boolean {
  if (!n) return false;
  return n.lineNumbers ?? (n.format === 'plain' ? s.lineNumbers : s.lineNumbersRich);
}
