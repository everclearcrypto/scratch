import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

// Find & replace for the rich editor. Matches never span paragraphs (like
// most editors); inline nodes such as images count as a single placeholder.

export interface FindQuery {
  text: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
}

export interface Match {
  from: number;
  to: number;
  /** Regex capture groups, for $1-style replacements. */
  groups: string[];
}

export interface FindStats {
  total: number;
  /** 1-based index of the current match, 0 when none. */
  current: number;
  error?: string;
}

export function buildRegExp(q: FindQuery): RegExp | null {
  if (!q.text) return null;
  let src = q.regex ? q.text : q.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (q.wholeWord) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`;
  return new RegExp(src, `gu${q.caseSensitive ? '' : 'i'}`);
}

/** All matches in the document, in order. Throws on an invalid regex. */
export function findMatches(doc: PMNode, q: FindQuery, limit = 10_000): Match[] {
  const re = buildRegExp(q);
  if (!re) return [];
  const out: Match[] = [];
  doc.descendants((block, blockPos) => {
    if (out.length >= limit) return false;
    if (!block.isTextblock) return true;
    // Flatten the block to a string, remembering where each character lives.
    let text = '';
    const pos: number[] = [];
    block.forEach((child, offset) => {
      const start = blockPos + 1 + offset;
      if (child.isText) {
        for (let i = 0; i < child.text!.length; i++) pos.push(start + i);
        text += child.text;
      } else {
        pos.push(start);
        text += '￼';
      }
    });
    pos.push(blockPos + 1 + block.content.size);
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) && out.length < limit) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      out.push({ from: pos[m.index], to: pos[m.index + m[0].length - 1] + 1, groups: m.slice(1).map((g) => g ?? '') });
    }
    return false;
  });
  return out;
}

/** Replacement text for one match ($1…$9 and $& when using regular expressions). */
export function expandReplacement(replacement: string, matched: string, groups: string[], regex: boolean): string {
  if (!regex) return replacement;
  return replacement.replace(/\$(\$|&|\d)/g, (_s, g: string) => (g === '$' ? '$' : g === '&' ? matched : (groups[Number(g) - 1] ?? '')));
}

interface FindState {
  query: FindQuery | null;
  matches: Match[];
  index: number;
  error?: string;
  deco: DecorationSet;
}

export const findKey = new PluginKey<FindState>('scratchFind');

function decorate(doc: PMNode, matches: Match[], index: number): DecorationSet {
  return DecorationSet.create(
    doc,
    matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === index ? 'find-match find-current' : 'find-match' })),
  );
}

function compute(doc: PMNode, query: FindQuery | null, near: number): Omit<FindState, 'query'> {
  if (!query?.text) return { matches: [], index: -1, deco: DecorationSet.empty };
  try {
    const matches = findMatches(doc, query);
    let index = matches.findIndex((m) => m.from >= near);
    if (index < 0) index = matches.length ? 0 : -1;
    return { matches, index, deco: decorate(doc, matches, index) };
  } catch (e) {
    return { matches: [], index: -1, error: (e as Error).message, deco: DecorationSet.empty };
  }
}

export const FindReplace = Extension.create({
  name: 'findReplace',
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findKey,
        state: {
          init: () => ({ query: null, matches: [], index: -1, deco: DecorationSet.empty }),
          apply(tr, prev, _old, state) {
            const meta = tr.getMeta(findKey) as { query?: FindQuery | null; index?: number } | undefined;
            if (meta && 'query' in meta) return { query: meta.query ?? null, ...compute(state.doc, meta.query ?? null, state.selection.from) };
            if (meta?.index !== undefined) return { ...prev, index: meta.index, deco: decorate(state.doc, prev.matches, meta.index) };
            if (tr.docChanged && prev.query) return { query: prev.query, ...compute(state.doc, prev.query, state.selection.from) };
            return prev;
          },
        },
        props: {
          decorations: (state) => findKey.getState(state)?.deco,
        },
      }),
    ];
  },
});

const stateOf = (s: EditorState) => findKey.getState(s)!;
const stats = (s: EditorState): FindStats => {
  const f = stateOf(s);
  return { total: f.matches.length, current: f.index + 1, error: f.error };
};

function select(view: EditorView, index: number) {
  const m = stateOf(view.state).matches[index];
  if (!m) return;
  const tr: Transaction = view.state.tr.setMeta(findKey, { index }).setSelection(TextSelection.create(view.state.doc, m.from, m.to));
  view.dispatch(tr.scrollIntoView());
}

export const richFind = {
  setQuery(view: EditorView, query: FindQuery | null): FindStats {
    view.dispatch(view.state.tr.setMeta(findKey, { query }));
    return stats(view.state);
  },
  step(view: EditorView, dir: 1 | -1): FindStats {
    const f = stateOf(view.state);
    if (!f.matches.length) return stats(view.state);
    select(view, (f.index + dir + f.matches.length) % f.matches.length);
    return stats(view.state);
  },
  replaceOne(view: EditorView, replacement: string): FindStats {
    const f = stateOf(view.state);
    const m = f.matches[f.index];
    if (!m || !f.query) return stats(view.state);
    const matched = view.state.doc.textBetween(m.from, m.to, '\n', '￼');
    const text = expandReplacement(replacement, matched, m.groups, f.query.regex);
    const tr = text ? view.state.tr.insertText(text, m.from, m.to) : view.state.tr.delete(m.from, m.to);
    view.dispatch(tr);
    // Recomputed on docChanged; move to the match after the replacement.
    const next = stateOf(view.state).matches.findIndex((x) => x.from >= m.from + text.length);
    if (next >= 0) select(view, next);
    return stats(view.state);
  },
  replaceAll(view: EditorView, replacement: string): number {
    const f = stateOf(view.state);
    if (!f.matches.length || !f.query) return 0;
    const tr = view.state.tr;
    // Back to front so earlier positions stay valid; one transaction = one undo step.
    for (const m of [...f.matches].reverse()) {
      const matched = view.state.doc.textBetween(m.from, m.to, '\n', '￼');
      const text = expandReplacement(replacement, matched, m.groups, f.query.regex);
      if (text) tr.insertText(text, m.from, m.to);
      else tr.delete(m.from, m.to);
    }
    view.dispatch(tr);
    return f.matches.length;
  },
};
