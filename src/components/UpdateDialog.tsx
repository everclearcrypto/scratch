import { useEffect, type ReactNode } from 'react';
import { ArrowUpCircle, Download, X } from 'lucide-react';
import { installUpdate, useUpdates } from '../persist/updates';

/** Release notes are the CHANGELOG section: render its bullets and **bold** simply. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={i}>{part.slice(2, -2)}</strong>
    ) : part.length > 2 && part.startsWith('*') && part.endsWith('*') ? (
      <em key={i}>{part.slice(1, -1)}</em>
    ) : (
      part.replace(/`/g, '')
    ),
  );
}

export function ReleaseNotes({ text }: { text: string }) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const items: ReactNode[] = [];
  let bullets: string[] = [];
  const flushBullets = () => {
    if (bullets.length) items.push(<ul key={items.length}>{bullets.map((b, i) => <li key={i}>{inline(b)}</li>)}</ul>);
    bullets = [];
  };
  for (const l of lines) {
    if (/^[-*]\s+/.test(l)) bullets.push(l.replace(/^[-*]\s+/, ''));
    else {
      flushBullets();
      items.push(<p key={items.length}>{inline(l.replace(/^#+\s*/, ''))}</p>);
    }
  }
  flushBullets();
  return <div className="release-notes">{items}</div>;
}

/** "Scratch x.y.z is available": what's new, then install and restart. */
export function UpdateDialog() {
  const u = useUpdates();
  const busy = u.status === 'downloading' || u.status === 'installing';
  const close = () => !busy && u.setDialog(false);

  useEffect(() => {
    if (!u.dialogOpen) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  if (!u.dialogOpen || !u.version) return null;
  return (
    <div className="overlay" onMouseDown={close}>
      <div className="modal update-modal" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Update available">
        <div className="drawer-head">
          <h2>
            <ArrowUpCircle size={18} className="update-icon" /> Scratch {u.version} is available
          </h2>
          <button className="icon-btn" onClick={close} disabled={busy} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <p className="setting-hint update-sub">
          You have {u.current ?? 'an older version'}. Your notes stay exactly where they are; Scratch closes for a few seconds and reopens on the new version.
        </p>
        {u.notes ? <ReleaseNotes text={u.notes} /> : <p className="setting-hint">No release notes for this version.</p>}
        {busy && (
          <div className="update-progress" aria-live="polite">
            <div className="update-bar">
              <i style={{ width: `${Math.round((u.progress ?? 0.15) * 100)}%` }} className={u.progress === null ? 'indeterminate' : ''} />
            </div>
            <span>{u.status === 'installing' ? 'Saving and installing…' : `Downloading… ${u.progress !== null ? Math.round(u.progress * 100) + '%' : ''}`}</span>
          </div>
        )}
        {u.status === 'error' && u.error && <p className="import-error">{u.error}</p>}
        <div className="modal-actions">
          <button className="btn" onClick={close} disabled={busy}>
            Later
          </button>
          <button className="btn primary" autoFocus disabled={busy} onClick={() => void installUpdate()}>
            <Download size={15} /> {u.status === 'error' ? 'Try again' : 'Install and restart'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Title-bar pill while an update is waiting. */
export function UpdatePill() {
  const status = useUpdates((s) => s.status);
  const version = useUpdates((s) => s.version);
  const setDialog = useUpdates((s) => s.setDialog);
  if (!version || !['available', 'downloading', 'installing', 'error'].includes(status)) return null;
  return (
    <button className="update-pill" title={`Scratch ${version} is available`} onClick={() => setDialog(true)}>
      <ArrowUpCircle size={14} /> Update
    </button>
  );
}
