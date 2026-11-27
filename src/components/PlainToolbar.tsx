import { Clock, FileType2, Hash, History, Search, StickyNote, Tag } from 'lucide-react';
import { insertTimestamp } from '../lib/daily';
import { useStore } from '../state/store';
import { SYNTAXES } from '../editor/codemirror';
import { requestConvert } from '../lib/actions';
import { useUi } from './uiStore';
import { useSettings } from '../state/settings';
import { showsLineNumbers } from '../lib/notes';

/** Toolbars scroll sideways when narrow (split view, portrait); let the mouse wheel do it. */
export function wheelScrollsX(e: React.WheelEvent<HTMLElement>) {
  const el = e.currentTarget;
  if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY;
}

/** Line numbers for this note (both toolbars). Lit when on. */
export function LineNumbersButton({ id }: { id: string }) {
  const note = useStore((s) => s.notes[id]);
  const on = useSettings((s) => showsLineNumbers(note, s));
  return (
    <button
      className={`tb-btn${on ? ' on' : ''}`}
      title={on ? 'Line numbers: on for this note' : 'Line numbers: off for this note'}
      aria-pressed={on}
      onMouseDown={(e) => e.preventDefault()} // keep the editor's selection
      onClick={() => useStore.getState().setLineNumbers(id, !on)}
    >
      <Hash size={16} />
    </button>
  );
}

/** Rich / Plain switch shown at the right of both toolbars. */
export function NoteTypeSwitch({ id }: { id: string }) {
  const format = useStore((s) => s.notes[id]?.format);
  return (
    <div className="mini-seg type-switch" title="Note type">
      <button className={format === 'rich' ? 'on' : ''} onClick={() => format !== 'rich' && requestConvert(id, 'rich')}>
        <StickyNote size={13} /> Rich
      </button>
      <button className={format === 'plain' ? 'on' : ''} onClick={() => format !== 'plain' && requestConvert(id, 'plain')}>
        <FileType2 size={13} /> Plain
      </button>
    </div>
  );
}

export function PlainToolbar({ id }: { id: string }) {
  const syntax = useStore((s) => s.notes[id]?.syntax ?? null);
  const setSyntax = useStore((s) => s.setSyntax);
  return (
    <div className="toolbar plain-toolbar" onWheel={wheelScrollsX}>
      <FileType2 size={15} />
      <select
        className="syntax-select"
        value={syntax ?? ''}
        title="Syntax colouring"
        onChange={(e) => setSyntax(id, e.target.value || null)}
      >
        {SYNTAXES.map((s) => (
          <option key={s.label} value={s.id ?? ''}>
            {s.label}
          </option>
        ))}
      </select>
      <span className="tb-hint">Monospace · nothing gets formatted</span>
      <span className="grow" />
      <button className="tb-btn" title="Insert date & time (Alt+Shift+D date, Alt+Shift+T time)" onClick={() => insertTimestamp('both')}>
        <Clock size={16} />
      </button>
      <button className="tb-btn" title="Find & replace (Ctrl+F)" onClick={() => useUi.getState().openFind('find')}>
        <Search size={16} />
      </button>
      <LineNumbersButton id={id} />
      <button className="tb-btn" title="Tags" onClick={() => useUi.getState().setTagEdit(id)}>
        <Tag size={16} />
      </button>
      <button className="tb-btn" title="Version history (Ctrl+Shift+H)" onClick={() => useUi.getState().setHistory(id)}>
        <History size={16} />
      </button>
      <NoteTypeSwitch id={id} />
    </div>
  );
}
