import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { registerFlusher } from '../editor/editorRegistry';

const SAVE_DELAY = 250;

// Interim plain-text editor. Replaced by CodeMirror 6 (line numbers, syntax
// colouring, find/replace) in the editing-improvements phase.
export function PlainPane({ noteId, active }: { noteId: string; active: boolean }) {
  const updatePlain = useStore((s) => s.updatePlain);
  const [value, setValue] = useState(() => useStore.getState().notes[noteId]?.plain ?? '');
  const ref = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(value);
  latest.current = value;

  // Pick up changes made elsewhere (e.g. restoring a version) when nothing is pending here.
  const stored = useStore((s) => s.notes[noteId]?.plain);
  useEffect(() => {
    if (stored !== undefined && timer.current === undefined && stored !== latest.current) setValue(stored);
  }, [stored]);

  const reveal = useStore((s) => (s.reveal?.id === noteId ? s.reveal.term : null));
  useEffect(() => {
    if (!active) return;
    requestAnimationFrame(() => {
      const ta = ref.current;
      if (!ta) return;
      ta.focus({ preventScroll: !reveal });
      if (reveal) {
        useStore.getState().setReveal(null);
        const text = ta.value.toLowerCase();
        const word = reveal.toLowerCase().split(/\s+/).find((w) => w && text.includes(w));
        if (word) {
          const i = text.indexOf(word);
          ta.setSelectionRange(i, i + word.length);
          // Scroll the match into view: measure with the text up to the match.
          const lines = ta.value.slice(0, i).split('\n').length;
          ta.scrollTop = Math.max(0, (lines - 5) * parseFloat(getComputedStyle(ta).lineHeight || '20'));
        }
      }
    });
  }, [active, reveal]);

  useEffect(() => {
    const flush = () => {
      if (timer.current === undefined) return;
      window.clearTimeout(timer.current);
      timer.current = undefined;
      updatePlain(noteId, latest.current);
    };
    registerFlusher(noteId, flush);
    return () => {
      flush();
      registerFlusher(noteId, null);
    };
  }, [noteId, updatePlain]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      document.execCommand('insertText', false, '\t'); // keeps native undo
    }
  };

  return (
    <div className="pane plain-pane" hidden={!active}>
      <textarea
        ref={ref}
        className="plain-editor"
        spellCheck={false}
        value={value}
        placeholder="Plain text — no formatting gets in the way."
        onKeyDown={onKeyDown}
        onChange={(e) => {
          const text = e.target.value;
          setValue(text);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => {
            timer.current = undefined;
            updatePlain(noteId, text);
          }, SAVE_DELAY);
        }}
      />
    </div>
  );
}
