import { useEffect, useState } from 'react';
import { Link2, X } from 'lucide-react';
import { backlinkSources } from '../lib/noteLinks';
import { displayTitle } from '../lib/notes';
import { useStore } from '../state/store';
import { NoteIcon } from './NoteIcon';
import { useUi } from './uiStore';

export function Backlinks() {
  const id = useUi((s) => s.backlinksId);
  return id ? <BacklinksPanel key={id} id={id} /> : null;
}

function BacklinksPanel({ id }: { id: string }) {
  const notes = useStore((s) => s.notes);
  const [sources, setSources] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const close = () => useUi.getState().setBacklinks(null);
  const target = notes[id];

  useEffect(() => {
    let current = true;
    void backlinkSources([id]).then(
      (ids) => { if (current) { setSources(ids); setFailed(false); } },
      () => { if (current) setFailed(true); },
    );
    return () => { current = false; };
  }, [id, notes]);

  return (
    <div className="overlay" onMouseDown={close}>
      <div className="modal small backlinks" role="dialog" aria-modal="true" aria-label="Linked from"
        onMouseDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <div className="drawer-head">
          <h2><Link2 className="head-icon" size={17} /> Linked from</h2>
          <button className="icon-btn" aria-label="Close" autoFocus onClick={close}><X size={16} /></button>
        </div>
        {target && <p className="setting-hint">{displayTitle(target)}</p>}
        <div className="switcher-list">
          {failed ? <div className="switcher-empty">Could not load links.</div>
            : !sources ? <div className="switcher-empty">Loading…</div>
            : !sources.length ? <div className="switcher-empty">No notes link here yet.</div>
            : sources.map((sourceId) => {
              const note = notes[sourceId];
              return note && note.status !== 'trashed' && (
                <button className="switcher-row" key={sourceId} onClick={() => {
                  useUi.getState().setView(null);
                  useStore.getState().activate(sourceId);
                  close();
                }}>
                  <NoteIcon note={note} />
                  <span className="sw-main"><span className="sw-title">{displayTitle(note)}</span></span>
                  {note.status === 'archived' && <span className="sw-tag">archived</span>}
                </button>
              );
            })}
        </div>
      </div>
    </div>
  );
}
