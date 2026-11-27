import { useEffect, useRef } from 'react';
import { EditorView } from '@codemirror/view';
import { EditorSelection } from '@codemirror/state';
import { useStore } from '../state/store';
import { useSettings } from '../state/settings';
import { registerFindTarget, registerFlusher } from '../editor/editorRegistry';
import { compartments, createState, loadLanguage, optionExtensions, plainFind } from '../editor/codemirror';
import { showsLineNumbers } from '../lib/notes';

const SAVE_DELAY = 250;

/** Plain-text note: CodeMirror with line numbers, wrap, syntax colouring and find. */
export function PlainPane({ noteId, active, secondary = false }: { noteId: string; active: boolean; secondary?: boolean }) {
  const updatePlain = useStore((s) => s.updatePlain);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(useStore.getState().notes[noteId]?.plain ?? '');
  const own = useStore((s) => s.notes[noteId]?.lineNumbers ?? null);
  const lineNumbers = useSettings((s) => own ?? s.lineNumbers);
  const wrap = useSettings((s) => s.wrapPlain);
  const tabSize = useSettings((s) => s.tabSize);
  const syntax = useStore((s) => s.notes[noteId]?.syntax ?? null);

  // Create once per note.
  useEffect(() => {
    const flush = () => {
      if (timer.current === undefined) return;
      window.clearTimeout(timer.current);
      timer.current = undefined;
      updatePlain(noteId, latest.current);
    };
    const s = useSettings.getState();
    const v = new EditorView({
      parent: host.current!,
      state: createState(latest.current, { lineNumbers: showsLineNumbers(useStore.getState().notes[noteId], s), wrap: s.wrapPlain, tabSize: s.tabSize }, (text) => {
        latest.current = text;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          timer.current = undefined;
          updatePlain(noteId, text);
        }, SAVE_DELAY);
      }),
    });
    view.current = v;
    const key = secondary ? `${noteId}#split` : noteId;
    registerFlusher(key, flush);
    if (!secondary) registerFindTarget(noteId, plainFind(v));
    return () => {
      flush();
      registerFlusher(key, null);
      if (!secondary) registerFindTarget(noteId, null);
      v.destroy();
      view.current = null;
    };
  }, [noteId, updatePlain, secondary]);

  // Settings changes apply live.
  useEffect(() => {
    view.current?.dispatch({
      effects: [
        compartments.gutter.reconfigure(optionExtensions.gutter(lineNumbers)),
        compartments.wrap.reconfigure(optionExtensions.wrap(wrap)),
        compartments.tab.reconfigure(optionExtensions.tab(tabSize)),
      ],
    });
  }, [lineNumbers, wrap, tabSize]);

  useEffect(() => {
    let cancelled = false;
    void loadLanguage(syntax).then((ext) => {
      if (!cancelled) view.current?.dispatch({ effects: compartments.lang.reconfigure(ext) });
    });
    return () => {
      cancelled = true;
    };
  }, [syntax]);

  // Pick up changes made elsewhere (restoring a version) when nothing is pending here.
  const stored = useStore((s) => s.notes[noteId]?.plain);
  useEffect(() => {
    const v = view.current;
    if (!v || stored === undefined || timer.current !== undefined || stored === latest.current) return;
    latest.current = stored;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: stored } });
  }, [stored]);

  // Focus on activation; after opening from search, select the first match.
  const reveal = useStore((s) => (s.reveal?.id === noteId ? s.reveal.term : null));
  useEffect(() => {
    const v = view.current;
    if (!active || secondary || !v) return;
    requestAnimationFrame(() => {
      v.focus();
      if (!reveal) return;
      useStore.getState().setReveal(null);
      const text = v.state.doc.toString().toLowerCase();
      const word = reveal.toLowerCase().split(/\s+/).find((w) => w && text.includes(w));
      if (word) {
        const i = text.indexOf(word);
        v.dispatch({ selection: EditorSelection.range(i, i + word.length), scrollIntoView: true });
      }
    });
  }, [active, reveal]);

  return <div className="pane plain-pane" hidden={!active} ref={host} />;
}
