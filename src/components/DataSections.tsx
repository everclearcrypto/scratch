import { useEffect, useState } from 'react';
import { ArchiveRestore, DatabaseBackup, FolderInput, FolderOpen, Package, ShieldCheck, Sparkles } from 'lucide-react';
import { useSettings } from '../state/settings';
import { useStore } from '../state/store';
import { isTauri } from '../lib/platform';
import { backend, type AttachmentReport, type BackupFile } from '../persist/backend';
import { backupNow, stamp, useBackupStatus } from '../persist/backups';
import { flushAll, flushRequired } from '../persist/autosave';
import { flushCapture } from '../persist/captureSave';
import { exportAllNotes } from '../lib/exportAll';
import { formatSize } from '../editor/fileAttachment';
import { ago } from './Browser';
import { useUi } from './uiStore';

const toast = (t: string, tone?: 'error') => useStore.getState().showToast(t, tone);
const when = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** Verify a backup, then ask before replacing the library with it. */
async function restoreFrom(path: string) {
  try {
    const m = await backend.inspectBackup(path);
    useUi.getState().ask({
      title: 'Restore this backup?',
      body: `From ${when.format(new Date(m.createdAt))}: ${m.notes} notes, ${m.revisions} saved versions, ${m.attachments} attachments. It replaces everything in your library. Your current library is backed up first, so this can be undone by restoring that backup.`,
      confirmLabel: 'Restore',
      danger: true,
      onConfirm: async () => {
        try {
          await flushRequired();
          await flushCapture();
          await backend.restoreBackup(path, stamp());
          window.location.reload();
        } catch (e) {
          toast(`Restore failed: ${String(e)}`, 'error');
        }
      },
    });
  } catch (e) {
    toast(String(e), 'error');
  }
}

export function BackupSection() {
  const s = useSettings();
  const status = useBackupStatus();
  const [list, setList] = useState<BackupFile[]>([]);
  useEffect(() => {
    if (isTauri) void backend.listBackups(s.backupDir).then(setList).catch(() => setList([]));
  }, [s.backupDir, status.lastAuto, status.lastManual]);
  const last = Math.max(status.lastAuto ?? 0, status.lastManual ?? 0);

  return (
    <>
      <div className="sheet-label">Backups</div>
      <div className={`backup-status${last && !status.error ? '' : ' none'}`}>
        <ShieldCheck size={18} />
        <span>
          {status.running ? 'Backing up…' : last ? `Last backup ${ago(last)}` : 'No backup yet'}
          <small>{status.error ? `Last attempt failed: ${status.error}` : 'Notes, versions, attachments and settings, checked after writing.'}</small>
        </span>
      </div>
      <button
        className="btn wide"
        disabled={!isTauri || status.running}
        onClick={() =>
          void backupNow('manual')
            .then((r) => r && toast(`Backed up ${r.manifest.notes} notes`))
            .catch((e) => toast(`Backup failed: ${String(e)}`, 'error'))
        }
      >
        <DatabaseBackup size={16} /> Back up now
      </button>
      <div className="setting-row">
        <span>Automatic backups</span>
        <select value={s.backupEveryHours} onChange={(e) => s.set({ backupEveryHours: Number(e.target.value) })}>
          <option value={0}>Off</option>
          <option value={6}>Every 6 hours</option>
          <option value={24}>Daily</option>
          <option value={168}>Weekly</option>
        </select>
      </div>
      <div className="setting-row">
        <span>Keep</span>
        <select value={s.backupKeep} onChange={(e) => s.set({ backupKeep: Number(e.target.value) })}>
          {[7, 14, 30, 60].map((n) => (
            <option key={n} value={n}>
              Last {n} automatic backups
            </option>
          ))}
        </select>
      </div>
      <div className="setting-row">
        <span className="path-label" title={s.backupDir ?? 'Scratch data folder\\backups'}>
          {s.backupDir ?? 'In the Scratch data folder'}
        </span>
        <span className="row-actions">
          <button
            className="btn small"
            disabled={!isTauri}
            onClick={async () => {
              const dir = await backend.pickFolder('Choose a backup folder');
              if (dir) s.set({ backupDir: dir });
            }}
          >
            <FolderInput size={14} /> Change…
          </button>
          {s.backupDir && (
            <button className="btn small ghost" onClick={() => s.set({ backupDir: null })}>
              Default
            </button>
          )}
        </span>
      </div>
      <p className="setting-hint">Tip: a folder on another drive (or one that Proton Drive syncs) protects you if this PC's disk fails.</p>
      {list.length > 0 && (
        <div className="backup-list">
          {list.slice(0, 6).map((b) => (
            <div key={b.path} className="backup-row">
              <span className={`bk-kind k-${b.kind}`}>{b.kind === 'before' ? 'safety' : b.kind}</span>
              <span className="bk-when">{when.format(new Date(b.modified))}</span>
              <span className="bk-size">{formatSize(b.size)}</span>
              <button className="btn small ghost" onClick={() => void restoreFrom(b.path)}>
                Restore…
              </button>
            </div>
          ))}
        </div>
      )}
      <button
        className="btn wide"
        disabled={!isTauri}
        onClick={async () => {
          const p = await backend.pickBackupFile();
          if (p) await restoreFrom(p);
        }}
      >
        <ArchiveRestore size={16} /> Restore from a backup file…
      </button>
    </>
  );
}

export function ExportSection() {
  const [progress, setProgress] = useState<string | null>(null);
  return (
    <>
      <div className="sheet-label">Export</div>
      <p className="setting-hint">
        Every note as ordinary files you can open without Scratch: Markdown for rich notes (with tags and dates at the top), text for plain notes,
        and a folder of images and attachments.
      </p>
      <button
        className="btn wide"
        disabled={!isTauri || progress !== null}
        onClick={async () => {
          try {
            setProgress('Starting…');
            const r = await exportAllNotes((d, t) => setProgress(`${d} of ${t}`));
            if (r) toast(`Exported ${r.notes} notes to ${r.root}`);
          } catch (e) {
            toast(`Export failed: ${String(e)}`, 'error');
          } finally {
            setProgress(null);
          }
        }}
      >
        <Package size={16} /> {progress ? `Exporting… ${progress}` : 'Export all notes as files…'}
      </button>
    </>
  );
}

export function CleanupSection() {
  const [report, setReport] = useState<AttachmentReport | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div className="sheet-label">Storage</div>
      {report ? (
        <p className="setting-hint">
          {report.files} attachments use {formatSize(report.bytes) || '0 B'}.{' '}
          {report.unused.length
            ? `${report.unused.length} (${formatSize(report.unusedBytes)}) aren't used by any note or saved version.`
            : 'All of them are in use.'}
        </p>
      ) : (
        <p className="setting-hint">Images stay on disk while any note or saved version uses them. Removing them from a note doesn't delete the file.</p>
      )}
      {report && report.unused.length > 0 ? (
        <button
          className="btn wide"
          disabled={busy}
          onClick={() =>
            useUi.getState().ask({
              title: 'Delete unused attachments?',
              body: `${report.unused.length} files (${formatSize(report.unusedBytes)}) that no note, trashed note or saved version refers to will be deleted. Files added in the last day are never included. Backups made before now still contain them.`,
              confirmLabel: 'Delete unused files',
              danger: true,
              onConfirm: async () => {
                setBusy(true);
                try {
                  await flushRequired();
                  const r = await backend.deleteUnusedAttachments();
                  toast(`Freed ${formatSize(r.unusedBytes) || '0 B'}`);
                  setReport(await backend.attachmentReport());
                } catch (e) {
                  toast(String(e), 'error');
                } finally {
                  setBusy(false);
                }
              },
            })
          }
        >
          <Sparkles size={16} /> Delete {report.unused.length} unused files
        </button>
      ) : (
        <button
          className="btn wide"
          disabled={!isTauri || busy}
          onClick={async () => {
            setBusy(true);
            try {
              await flushAll();
              setReport(await backend.attachmentReport());
            } finally {
              setBusy(false);
            }
          }}
        >
          <FolderOpen size={16} /> Check attachment storage
        </button>
      )}
    </>
  );
}
