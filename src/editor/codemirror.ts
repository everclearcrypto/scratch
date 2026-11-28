import { Decoration, EditorView, MatchDecorator, ViewPlugin, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, placeholder, type ViewUpdate } from '@codemirror/view';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  SearchQuery, closeSearchPanel, findNext, findPrevious, getSearchQuery, openSearchPanel, replaceAll, replaceNext, search, setSearchQuery,
} from '@codemirror/search';
import { HighlightStyle, bracketMatching, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import type { FindQuery, FindStats } from './find';
import { openNoteLink } from '../lib/noteLinks';
import { noteLinkPattern } from '../lib/noteLinkSyntax';

const noteLinkMatcher = new MatchDecorator({
  regexp: noteLinkPattern(),
  decoration: ([href]) => Decoration.mark({ class: 'cm-note-link', attributes: { 'data-note-link': href, title: 'Ctrl+click to open note' } }),
});
const noteLinks = ViewPlugin.fromClass(class {
  decorations;
  constructor(view: EditorView) { this.decorations = noteLinkMatcher.createDeco(view); }
  update(update: ViewUpdate) { this.decorations = noteLinkMatcher.updateDeco(update, this.decorations); }
}, {
  decorations: (value) => value.decorations,
  eventHandlers: {
    click(event) {
      if (!(event.ctrlKey || event.metaKey) || !(event.target instanceof Element)) return false;
      const href = event.target.closest('[data-note-link]')?.getAttribute('data-note-link');
      if (!href) return false;
      openNoteLink(href);
      return true;
    },
  },
});

// Plain-text editor setup. Colours come from the app's CSS variables so every
// theme (and light/dark) applies without rebuilding the editor.

export const SYNTAXES = [
  { id: null, label: 'Plain text' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'json', label: 'JSON' },
  { id: 'javascript', label: 'JavaScript / TS' },
  { id: 'python', label: 'Python' },
  { id: 'css', label: 'CSS' },
  { id: 'html', label: 'HTML / XML' },
] as const;

export async function loadLanguage(id: string | null | undefined): Promise<Extension> {
  switch (id) {
    case 'markdown':
      return (await import('@codemirror/lang-markdown')).markdown();
    case 'json':
      return (await import('@codemirror/lang-json')).json();
    case 'javascript':
      return (await import('@codemirror/lang-javascript')).javascript({ typescript: true, jsx: true });
    case 'python':
      return (await import('@codemirror/lang-python')).python();
    case 'css':
      return (await import('@codemirror/lang-css')).css();
    case 'html':
      return (await import('@codemirror/lang-html')).html();
    default:
      return [];
  }
}

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: 'var(--a2)' },
  { tag: [t.string, t.special(t.string)], color: 'var(--tc-green)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--tc-orange)' },
  { tag: [t.comment, t.meta], color: 'var(--faint)', fontStyle: 'italic' },
  { tag: [t.propertyName, t.attributeName], color: 'var(--a1)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--tc-blue)' },
  { tag: [t.typeName, t.className, t.tagName], color: 'var(--a3)' },
  { tag: t.heading, fontWeight: '700', color: 'var(--text)' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.url], color: 'var(--link)', textDecoration: 'underline' },
  { tag: [t.quote], color: 'var(--muted)' },
  { tag: [t.processingInstruction, t.monospace], color: 'var(--a3)' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', background: 'transparent', color: 'var(--text)', fontSize: 'calc(var(--editor-size) - 1.5px)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.65', overflow: 'auto' },
  '.cm-content': { padding: '18px 0 30vh', caretColor: 'var(--a2)' },
  '.cm-line': { padding: '0 28px 0 10px' },
  '.cm-gutters': { background: 'transparent', border: 'none', color: 'var(--faint)', paddingLeft: '14px' },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '2.2em', fontVariantNumeric: 'tabular-nums' },
  '.cm-activeLine': { background: 'color-mix(in oklab, var(--text) 3.5%, transparent)' },
  '.cm-activeLineGutter': { background: 'transparent', color: 'var(--accent-text)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--a2)', borderLeftWidth: '2px' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': {
    background: 'var(--selection) !important',
  },
  '.cm-searchMatch': { background: 'color-mix(in oklab, var(--a3) 30%, transparent)', borderRadius: '2px' },
  '.cm-searchMatch-selected': { background: 'color-mix(in oklab, var(--a2) 60%, transparent)' },
  '.cm-matchingBracket': { background: 'color-mix(in oklab, var(--a1) 25%, transparent)', outline: 'none' },
  '.cm-placeholder': { color: 'var(--faint)' },
  '.cm-note-link': { color: 'var(--link)', textDecoration: 'underline' },
  '.cm-panels': { display: 'none' },
});

export interface PlainOptions {
  lineNumbers: boolean;
  wrap: boolean;
  tabSize: number;
}

export const compartments = {
  gutter: new Compartment(),
  wrap: new Compartment(),
  tab: new Compartment(),
  lang: new Compartment(),
};

export const optionExtensions = {
  gutter: (on: boolean) => (on ? [lineNumbers(), highlightActiveLineGutter()] : []),
  wrap: (on: boolean) => (on ? EditorView.lineWrapping : []),
  tab: (size: number) => [EditorState.tabSize.of(size), indentUnit.of('\t')],
};

export function createState(doc: string, opts: PlainOptions, onChange: (text: string) => void): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      history(),
      drawSelection(),
      highlightActiveLine(),
      bracketMatching(),
      keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
      // Search state and highlighting; the visible UI is Scratch's own find bar.
      search({ createPanel: () => ({ dom: document.createElement('div'), top: true }) }),
      syntaxHighlighting(highlight),
      theme,
      placeholder('Plain text — no formatting gets in the way.'),
      noteLinks,
      EditorView.contentAttributes.of({ spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' }),
      compartments.gutter.of(optionExtensions.gutter(opts.lineNumbers)),
      compartments.wrap.of(optionExtensions.wrap(opts.wrap)),
      compartments.tab.of(optionExtensions.tab(opts.tabSize)),
      compartments.lang.of([]),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) onChange(u.state.doc.toString());
      }),
    ],
  });
}

function stats(view: EditorView): FindStats {
  const q = getSearchQuery(view.state);
  if (!q.search) return { total: 0, current: 0 };
  if (!q.valid) return { total: 0, current: 0, error: 'Invalid pattern' };
  const cur = q.getCursor(view.state);
  const sel = view.state.selection.main;
  let total = 0;
  let current = 0;
  for (let r = cur.next(); !r.done && total < 10_000; r = cur.next()) {
    total++;
    if (r.value.from === sel.from && r.value.to === sel.to) current = total;
  }
  return { total, current };
}

/** Find target backed by CodeMirror's search engine. */
export function plainFind(view: EditorView) {
  return {
    setQuery(q: FindQuery | null): FindStats {
      if (!q || !q.text) {
        closeSearchPanel(view);
        view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: '' })) });
        return { total: 0, current: 0 };
      }
      openSearchPanel(view);
      view.dispatch({
        effects: setSearchQuery.of(new SearchQuery({ search: q.text, caseSensitive: q.caseSensitive, wholeWord: q.wholeWord, regexp: q.regex })),
      });
      return stats(view);
    },
    step(dir: 1 | -1): FindStats {
      (dir === 1 ? findNext : findPrevious)(view);
      return stats(view);
    },
    replaceOne(replacement: string): FindStats {
      const q = getSearchQuery(view.state);
      view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ ...q, replace: replacement })) });
      replaceNext(view);
      return stats(view);
    },
    replaceAll(replacement: string): number {
      const q = getSearchQuery(view.state);
      const before = stats(view).total;
      view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ ...q, replace: replacement })) });
      replaceAll(view);
      return before;
    },
    focus: () => view.focus(),
    insertText: (text: string) => {
      view.dispatch(view.state.replaceSelection(text));
      view.focus();
    },
  };
}
