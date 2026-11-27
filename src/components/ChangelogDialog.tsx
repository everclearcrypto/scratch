import { useEffect, useMemo } from 'react';
import { Sparkles, X } from 'lucide-react';
import changelog from '../../CHANGELOG.md?raw';
import { friendlyDate, parseChangelog } from '../lib/changelog';
import { useUpdates } from '../persist/updates';
import { ReleaseNotes } from './UpdateDialog';
import { useUi } from './uiStore';

/** "What's new": the whole CHANGELOG, bundled with the app (works offline). */
export function ChangelogDialog() {
  const open = useUi((s) => s.changelogOpen);
  const close = () => useUi.getState().setChangelog(false);
  const current = useUpdates((s) => s.current);
  const releases = useMemo(() => parseChangelog(changelog), []);
  // The version this copy was built as (the newest entry) if the app hasn't said yet.
  const installed = current ?? releases[0]?.version;

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open]);

  if (!open) return null;
  return (
    <div className="overlay" onMouseDown={close}>
      <div className="modal changelog-modal" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="What's new">
        <div className="drawer-head">
          <h2>
            <Sparkles size={18} className="update-icon" /> What's new
          </h2>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="changelog-list">
          {releases.map((r) => (
            <section key={r.version} className={`changelog-entry${r.version === installed ? ' current' : ''}`}>
              <header>
                <span className="changelog-version">{r.version}</span>
                {r.version === installed && <span className="nr-badge">installed</span>}
                <span className="grow" />
                <span className="changelog-date">{friendlyDate(r.date)}</span>
              </header>
              <ReleaseNotes text={r.notes} />
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
