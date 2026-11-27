import { useEffect, useState } from 'react';
import { FileType2, Import, StickyNote, X } from 'lucide-react';
import { useStore } from '../state/store';
import { backend, type NppTab } from '../persist/backend';
import { draftFromText } from '../lib/exporters';
import { useUi } from './uiStore';

const CODE_EXT = new Set(['js', 'ts', 'tsx', 'jsx', 'json', 'py', 'css', 'scss', 'html', 'htm', 'xml', 'ps1', 'bat', 'cmd', 'sh', 'cs', 'cpp', 'c', 'h', 'java', 'lua', 'sql', 'yml', 'yaml', 'toml', 'ini', 'cfg', 'log', 'csv', 'rs', 'go']);

function looksLikeCode(t: NppTab): boolean {
  if (CODE_EXT.has(t.ext)) return true;
  const lines = t.text.split('\n').slice(0, 200);
  const codey = lines.filter((l) => /[{};]\s*$|^\s*(function|const|let|var|import|def|class|public|private|<\/?\w+)/.test(l)).length;
  return lines.length > 4 && codey / lines.length > 0.3;
}

interface Row {
  tab: NppTab;
  include: boolean;
  format: 'rich' | 'plain';
}

/** One-time copy of the current Notepad++ session into Scratch. Read-only on Notepad++'s side. */
export function ImportDialog() {
  const open = useUi((s) => s.importOpen);
  const setOpen = useUi((s) => s.setImport);
  const addNotes = useStore((s) => s.addNotes);
  const showToast = useStore((s) => s.showToast);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRows(null);
    setError(null);
    backend
      .scanNotepadpp()
      .then((tabs) => {
        if (!tabs) setError('No Notepad++ session was found on this PC.');
        else setRows(tabs.map((tab) => ({ tab, include: tab.text.trim() !== '', format: looksLikeCode(tab) ? 'plain' : 'rich' })));
      })
      .catch((e) => setError(String(e)));
  }, [open]);

  if (!open) return null;
  const chosen = rows?.filter((r) => r.include) ?? [];
  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs!.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const doImport = () => {
    const drafts = chosen.map((r) => {
      // "new 3" style names say nothing; let the first line become the title.
      const title = /^new \d+$/i.test(r.tab.title) ? null : r.tab.title;
      return draftFromText(title, r.tab.text, r.format, r.tab.ext);
    });
    addNotes(drafts);
    setOpen(false);
    showToast(`Imported ${drafts.length} note${drafts.length === 1 ? '' : 's'} from Notepad++`);
  };

  return (
    <div className="overlay" onMouseDown={() => setOpen(false)}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Import from Notepad++">
        <div className="drawer-head">
          <h2>Import from Notepad++</h2>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <p className="setting-hint">
          Copies your open Notepad++ tabs into Scratch, in the same order, including unsaved ones. Notepad++ and its files are not changed.
        </p>
        {error && <p className="import-error">{error}</p>}
        {!rows && !error && <p className="setting-hint">Looking for your Notepad++ session…</p>}
        {rows && (
          <div className="import-list">
            {rows.map((r, i) => (
              <div key={i} className={`import-row${r.include ? '' : ' off'}`}>
                <input type="checkbox" checked={r.include} onChange={(e) => update(i, { include: e.target.checked })} />
                <div className="import-main">
                  <span className="import-title">{r.tab.title}</span>
                  <span className="import-meta">
                    {r.tab.unsaved ? 'Unsaved tab' : r.tab.source} · {r.tab.text.split('\n').length} lines
                  </span>
                </div>
                <div className="mini-seg">
                  <button className={r.format === 'rich' ? 'on' : ''} title="Rich text" onClick={() => update(i, { format: 'rich' })}>
                    <StickyNote size={13} /> Rich
                  </button>
                  <button className={r.format === 'plain' ? 'on' : ''} title="Plain text" onClick={() => update(i, { format: 'plain' })}>
                    <FileType2 size={13} /> Plain
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="modal-actions">
          <button className="btn" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <button className="btn primary" disabled={!chosen.length} onClick={doImport}>
            <Import size={16} /> Import {chosen.length || ''} {chosen.length === 1 ? 'note' : 'notes'}
          </button>
        </div>
      </div>
    </div>
  );
}
