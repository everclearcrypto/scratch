// In-app updates. Releases are published on GitHub with a signed installer and a
// latest.json manifest (scripts/release.ps1); the updater plugin checks the
// manifest, verifies the signature against the public key in tauri.conf.json,
// and runs the installer, which reopens Scratch on the new version.
import { create } from 'zustand';
import type { Update } from '@tauri-apps/plugin-updater';
import { isTauri } from '../lib/platform';
import { useSettings } from '../state/settings';
import { useStore } from '../state/store';
import { flushRequired } from './autosave';
import { flushCapture } from './captureSave';

type Status = 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'installing' | 'error';

interface UpdateState {
  status: Status;
  current: string | null;
  version: string | null;
  notes: string | null;
  /** 0–1 while downloading, null when the size isn't known. */
  progress: number | null;
  error: string | null;
  lastChecked: number | null;
  dialogOpen: boolean;
  setDialog: (open: boolean) => void;
}

export const useUpdates = create<UpdateState>((set) => ({
  status: 'idle',
  current: null,
  version: null,
  notes: null,
  progress: null,
  error: null,
  lastChecked: null,
  dialogOpen: false,
  setDialog: (dialogOpen) => set({ dialogOpen }),
}));

let pending: Update | null = null;

function friendly(e: unknown): string {
  const m = String(e);
  if (/signature/i.test(m)) return "The download didn't pass the signature check, so it wasn't installed.";
  if (/404|not found/i.test(m)) return 'No published release was found.';
  if (/network|dns|connect|timed out|offline/i.test(m)) return "Couldn't reach GitHub. Check your connection.";
  return m.replace(/^Error:\s*/, '');
}

/** Look for a newer release. `manual` reports "up to date" and errors to the user. */
export async function checkForUpdates(manual = false): Promise<void> {
  if (!isTauri) return;
  const st = useUpdates.getState();
  if (st.status === 'checking' || st.status === 'downloading' || st.status === 'installing') return;
  useUpdates.setState({ status: 'checking', error: null });
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check({ timeout: 20000 });
    useUpdates.setState({ lastChecked: Date.now() });
    if (!update) {
      pending = null;
      useUpdates.setState({ status: 'current', version: null, notes: null });
      return;
    }
    const isNew = useUpdates.getState().version !== update.version;
    pending = update;
    useUpdates.setState({ status: 'available', current: update.currentVersion, version: update.version, notes: update.body ?? null });
    if (manual) useUpdates.getState().setDialog(true);
    else if (isNew)
      useStore.getState().showToast(`Scratch ${update.version} is available`, undefined, { label: 'See what’s new', run: () => useUpdates.getState().setDialog(true) });
  } catch (e) {
    // Background checks fail quietly (offline, GitHub down); the next one retries.
    useUpdates.setState({ status: manual ? 'error' : pending ? 'available' : 'idle', error: manual ? friendly(e) : null });
  }
}

/** Download, save everything, then hand over to the installer (Scratch closes and reopens). */
export async function installUpdate(): Promise<void> {
  const update = pending;
  if (!update) return;
  useUpdates.setState({ status: 'downloading', progress: 0, error: null });
  try {
    let total = 0;
    let got = 0;
    await update.download((ev) => {
      if (ev.event === 'Started') total = ev.data.contentLength ?? 0;
      else if (ev.event === 'Progress') {
        got += ev.data.chunkLength;
        useUpdates.setState({ progress: total ? Math.min(1, got / total) : null });
      }
    });
    useUpdates.setState({ status: 'installing', progress: 1 });
    // The installer ends this process without the usual quit, so save first.
    await flushRequired();
    await flushCapture();
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('prepare_update');
    await flushRequired();
    await update.install();
  } catch (e) {
    useUpdates.setState({ status: 'error', error: friendly(e) });
  }
}

const SIX_HOURS = 6 * 60 * 60 * 1000;

/** Background checks: shortly after start, then every six hours (main window only). */
export function startUpdateChecks() {
  if (!isTauri) return;
  void import('@tauri-apps/api/app').then((a) => a.getVersion()).then((current) => useUpdates.setState({ current }));
  if (import.meta.env.DEV) return; // dev builds check only when asked (Settings → System)
  const tick = () => {
    if (useSettings.getState().autoCheckUpdates) void checkForUpdates(false);
  };
  window.setTimeout(tick, 15000);
  window.setInterval(tick, SIX_HOURS);
}
