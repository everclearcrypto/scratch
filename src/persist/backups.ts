import { create } from 'zustand';
import { useStore } from '../state/store';
import { useSettings } from '../state/settings';
import { isTauri } from '../lib/platform';
import { backend, type BackupManifest } from './backend';
import { flushAll } from './autosave';

// Automatic backups: checked shortly after start and then hourly. A backup is
// made when the interval has passed AND something changed since the last one.

export const useBackupStatus = create<{ lastAuto: number | null; lastManual: number | null; running: boolean; error: string | null }>(() => ({
  lastAuto: null,
  lastManual: null,
  running: false,
  error: null,
}));

const pad = (n: number) => String(n).padStart(2, '0');
/** Local time as YYYYMMDD-HHMMSS, used in backup file names. */
export function stamp(d = new Date()): string {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

async function loadTimes() {
  const [a, m] = await Promise.all([backend.getKv('last_auto_backup'), backend.getKv('last_manual_backup')]);
  useBackupStatus.setState({ lastAuto: a ? Number(a) : null, lastManual: m ? Number(m) : null });
}

export async function backupNow(kind: 'auto' | 'manual'): Promise<{ path: string; manifest: BackupManifest } | null> {
  if (!isTauri || useBackupStatus.getState().running) return null;
  const s = useSettings.getState();
  useBackupStatus.setState({ running: true, error: null });
  try {
    await flushAll();
    const r = await backend.createBackup(s.backupDir, kind, s.backupKeep, stamp());
    await loadTimes();
    return r;
  } catch (e) {
    useBackupStatus.setState({ error: String(e) });
    if (kind === 'manual') throw e;
    useStore.getState().showToast(`Automatic backup failed: ${String(e)}`, 'error');
    return null;
  } finally {
    useBackupStatus.setState({ running: false });
  }
}

async function maybeAutoBackup() {
  const hours = useSettings.getState().backupEveryHours;
  if (!hours) return;
  const { lastAuto, lastManual } = useBackupStatus.getState();
  const last = Math.max(lastAuto ?? 0, lastManual ?? 0);
  if (Date.now() - last < hours * 3600_000) return;
  const notes = Object.values(useStore.getState().notes);
  if (!notes.length) return;
  const newest = Math.max(...notes.map((n) => n.updatedAt));
  if (last && newest <= last) return; // nothing changed since the last backup
  await backupNow('auto');
}

export function startBackups() {
  if (!isTauri) return;
  void loadTimes().then(() => {
    window.setTimeout(() => void maybeAutoBackup(), 60_000); // after startup settles
    window.setInterval(() => void maybeAutoBackup(), 3600_000);
  });
}
