import { useStore, contentToNote } from '../state/store';
import { useSettings } from '../state/settings';
import { useUi } from '../components/uiStore';
import { appendClipboardToDaily, newNoteFromClipboard, openDaily } from '../lib/daily';
import type { Note } from '../types';
import type { NoteRow } from './backend';
import { flushRequired, knownHlc } from './autosave';
import { flushCapture } from './captureSave';
import { requestCaptureDestination } from '../lib/captureAppend';
import { useLibraries } from '../state/libraries';

// Main-window side of Windows integration: tray actions, notes arriving from
// the quick-capture window, close/minimise to tray, and quitting safely.

async function invoke<T>(cmd: string, args?: Record<string, unknown>) {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args);
}

export async function registerCaptureShortcut(): Promise<string | null> {
  const { captureShortcut, captureEnabled } = useSettings.getState();
  try {
    await invoke('set_capture_shortcut', { shortcut: captureShortcut, enabled: captureEnabled });
    return null;
  } catch (e) {
    return String(e);
  }
}

async function quit() {
  try {
    await flushRequired();
    await flushCapture();
    await invoke('quit_app');
  } catch (error) {
    useStore.getState().showToast(`Scratch stayed open: ${String(error)}`, 'error');
    await invoke('show_main_window').catch(() => {});
  }
}

function rowToNote(r: NoteRow, content: string): Note {
  const parsed = contentToNote(r.format, content);
  return {
    id: r.id,
    title: r.title,
    untitledNumber: r.untitledNumber,
    status: r.status,
    tags: r.tags,
    pinned: r.pinned,
    color: r.color,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    openedAt: r.openedAt,
    trashedAt: r.trashedAt,
    prevStatus: r.prevStatus,
    syntax: r.syntax,
    lineNumbers: r.lineNumbers ?? null,
    conflictOf: r.conflictOf,
    conflictDevice: r.conflictDevice,
    ...parsed,
    plain: parsed.format === 'plain' ? parsed.plain : r.plainText,
    loaded: true,
  };
}

export async function startSystem() {
  const { listen } = await import('@tauri-apps/api/event');
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const win = getCurrentWindow();

  const err = await registerCaptureShortcut();
  if (err) useStore.getState().showToast(`Quick capture shortcut: ${err}`, 'error');
  const trayDaily = (enabled: boolean) => void invoke('set_tray_daily', { enabled }).catch(() => {});
  if (!useSettings.getState().showToday) trayDaily(false);
  useSettings.subscribe((s, prev) => {
    if (s.captureShortcut !== prev.captureShortcut || s.captureEnabled !== prev.captureEnabled) {
      void registerCaptureShortcut().then((e) => e && useStore.getState().showToast(e, 'error'));
    }
    if (s.showToday !== prev.showToday) trayDaily(s.showToday);
    // A list that's been hidden shouldn't stay open.
    const v = useUi.getState().view;
    if ((v === 'inbox' && !s.showInbox) || (v === 'recent' && !s.showRecent)) useUi.getState().setView(null);
  });

  await listen<string>('tray-action', (e) => {
    const s = useStore.getState();
    switch (e.payload) {
      case 'new-note':
        useUi.getState().setView(null);
        s.newNote();
        break;
      case 'clipboard-note':
        void newNoteFromClipboard();
        break;
      case 'append-clipboard':
        void appendClipboardToDaily();
        break;
      case 'daily':
        void openDaily();
        break;
      case 'reopen':
        useUi.getState().setView(null);
        s.reopenClosed();
        break;
      case 'settings':
        useUi.getState().setSettings(true);
        break;
    }
  });

  // A note finished in the quick-capture window: open it here as a tab.
  await listen<{ id: string; expand: boolean; append?: boolean; libraryId?: string }>('capture-saved', async (e) => {
    if (e.payload.libraryId && e.payload.libraryId !== useLibraries.getState().active) return;
    const found = await invoke<[NoteRow, string] | null>('get_note', { id: e.payload.id });
    if (!found) return;
    const [row, content] = found;
    if (row.contentHlc) knownHlc.set(row.id, row.contentHlc);
    useStore.getState().insertNote(rowToNote(row, content), e.payload.expand);
    if (e.payload.append) requestCaptureDestination(row.id);
    else if (e.payload.expand) useUi.getState().setView(null);
    else useStore.getState().showToast('Quick note added');
  });

  await listen('app-quit', () => void quit());

  // Close button: keep running in the tray (asks once), or quit.
  await win.onCloseRequested(async (event) => {
    event.preventDefault();
    try {
      await flushRequired();
    } catch (error) {
      useStore.getState().showToast(`Scratch stayed open: ${String(error)}`, 'error');
      return;
    }
    const pref = useSettings.getState().closeToTray;
    if (pref === false) { await quit(); return; }
    if (pref === true) {
      await invoke('hide_main');
      return;
    }
    useUi.getState().ask({
      title: 'Keep Scratch running in the tray?',
      body: `Quick capture (${useSettings.getState().captureShortcut}) only works while Scratch is running. Closing the window can tuck it into the system tray instead of quitting. You can change this any time in Settings → System.`,
      confirmLabel: 'Keep in tray',
      cancelLabel: 'Quit Scratch',
      onConfirm: () => {
        useSettings.getState().set({ closeToTray: true });
        void invoke('hide_main');
      },
      onCancel: () => {
        useSettings.getState().set({ closeToTray: false });
        void quit();
      },
    });
  });

  await win.onResized(async () => {
    if (useSettings.getState().minimizeToTray && (await win.isMinimized())) await invoke('hide_main');
  });
}
