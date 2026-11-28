import { create } from 'zustand';
import { useStore } from '../state/store';
import { isTauri } from '../lib/platform';
import { backend, type SyncInfo, type SyncReport } from './backend';
import { flushRequired, knownHlc, markRemoteDeleted, setConflictHandler, useSaveStatus } from './autosave';
import { rowToNote } from './boot';
import { isSwitchingLibrary } from '../state/libraries';

// Sync scheduling and applying results to the open UI. The merge itself is in
// Rust (src-tauri/src/sync). Runs: shortly after start, every 10 minutes,
// a minute after you stop editing, when the window regains focus (if it's
// been a while), and on "Sync now".

export type SyncState = 'off' | 'idle' | 'syncing' | 'error';

export const useSync = create<{ state: SyncState; info: SyncInfo | null; lastReport: SyncReport | null; error: string | null }>(() => ({
  state: 'off',
  info: null,
  lastReport: null,
  error: null,
}));

const enabled = () => {
  const p = useSync.getState().info?.config.provider;
  return p === 'folder' || p === 'gdrive';
};

export async function refreshSyncInfo() {
  if (!isTauri) return;
  const info = await backend.syncInfo();
  useSync.setState((s) => ({ info, state: info.config.provider === 'folder' || info.config.provider === 'gdrive' ? (s.state === 'off' ? 'idle' : s.state) : 'off' }));
}

/** Bring changed notes from the database into the open UI. */
export async function applyChanges(changed: string[], deleted: string[]) {
  const s = useStore.getState();
  const gone = deleted.filter((id) => s.notes[id]);
  if (gone.length) {
    markRemoteDeleted(gone);
    s.deleteForever(gone);
  }
  for (const id of [...new Set(changed)]) {
    const found = await backend.getNote(id);
    if (!found) continue;
    const [row, content] = found;
    if (row.contentHlc) knownHlc.set(id, row.contentHlc); // before the store update, so autosave sees no conflict
    const fresh = rowToNote(row, content);
    useStore.setState((st) => {
      const prev = st.notes[id];
      // Keep local-only state (when it was last opened here).
      const note = prev ? { ...fresh, openedAt: prev.openedAt } : fresh;
      return { notes: { ...st.notes, [id]: note } };
    });
  }
}

let running = false;
export async function syncNow(manual = false): Promise<SyncReport | null> {
  if (!isTauri || running || isSwitchingLibrary() || !enabled()) return null;
  running = true;
  useSync.setState({ state: 'syncing', error: null });
  try {
    await flushRequired();
    const report = await backend.syncNow();
    if (report.groupsChanged) useStore.getState().setGroups(await backend.listGroups());
    await applyChanges([...report.changed, ...report.conflicts], report.deleted);
    useSync.setState({ state: 'idle', lastReport: report });
    if (report.conflicts.length) {
      useStore
        .getState()
        .showToast(`${report.conflicts.length} note${report.conflicts.length === 1 ? ' was' : 's were'} edited on both PCs — both versions kept`);
    } else if (manual) {
      const n = new Set(report.changed).size;
      useStore.getState().showToast(n ? `Synced · ${n} note${n === 1 ? '' : 's'} updated` : 'Synced · everything is up to date');
    }
    return report;
  } catch (e) {
    useSync.setState({ state: 'error', error: String(e) });
    if (manual) useStore.getState().showToast(`Sync failed: ${String(e)}`, 'error');
    return null;
  } finally {
    running = false;
    void refreshSyncInfo();
  }
}

let editTimer: number | undefined;
export function startSync() {
  if (!isTauri) return;
  // Conflict copies made while saving (another window/sync changed the note).
  setConflictHandler((ids) => {
    void applyChanges(ids, []).then(() =>
      useStore.getState().showToast('This note changed elsewhere while you were editing — your text was kept as a conflict copy'),
    );
  });
  void refreshSyncInfo().then(() => {
    window.setTimeout(() => void syncNow(), 5_000);
    window.setInterval(() => void syncNow(), 10 * 60_000);
  });
  // A minute after edits settle.
  useSaveStatus.subscribe((s, prev) => {
    if (s.state === 'saved' && prev.state === 'saving' && enabled()) {
      window.clearTimeout(editTimer);
      editTimer = window.setTimeout(() => void syncNow(), 60_000);
    }
  });
  window.addEventListener('focus', () => {
    const last = useSync.getState().info?.lastSync ?? 0;
    if (Date.now() - last > 2 * 60_000) void syncNow();
  });
}
