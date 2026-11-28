import { useEffect } from 'react';
import { useStore } from './state/store';
import { useSettings } from './state/settings';
import { saveCopy, openFiles } from './lib/actions';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { Workspace } from './components/Workspace';
import { StatusBar } from './components/StatusBar';
import { ContextMenu } from './components/ContextMenu';
import { QuickSwitcher } from './components/QuickSwitcher';
import { SettingsPanel } from './components/SettingsPanel';
import { ImportDialog } from './components/ImportDialog';
import { SaveDialog } from './components/SaveDialog';
import { BulkTagDialog } from './components/BulkTagDialog';
import { Backlinks } from './components/Backlinks';
import { OcrDialog } from './components/Ocr';
import { VersionHistory } from './components/VersionHistory';
import { useUi } from './components/uiStore';
import { ConfirmDialog, Lightbox, PromptDialog } from './components/Overlays';
import { CompareDialog } from './components/Conflicts';
import { CommandPalette } from './components/CommandPalette';
import { UpdateDialog } from './components/UpdateDialog';
import { ChangelogDialog } from './components/ChangelogDialog';
import { insertTimestamp, openDaily } from './lib/daily';
import { navigateHistory } from './state/navigation';

function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      const ui = useUi.getState();
      const settings = useSettings.getState();
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const dialogOpen = ui.saveDialogId || ui.bulkTagIds || ui.noteLinkSourceId || ui.appendRequests.length || ui.backlinksId || ui.ocrImage || ui.historyId || ui.importOpen || ui.settingsOpen || ui.confirm || ui.prompt || ui.lightbox;
      const browsing = ui.view && !ui.focusMode;
      if (e.key === 'Escape' && ui.view === 'groups' &&
        e.target instanceof Element && e.target.closest('.group-drag-handle[aria-pressed="true"]')) return;
      let handled = true;
      if (e.altKey && !ctrl && !e.shiftKey && !dialogOpen && !s.switcherOpen && !ui.paletteOpen && (k === 'arrowleft' || k === 'arrowright')) {
        navigateHistory(k === 'arrowleft' ? -1 : 1);
      } else if (ctrl && !e.shiftKey && k === 'n') {
        ui.setView(null);
        s.newNote();
      } else if (ctrl && e.shiftKey && k === 'n') {
        ui.setView(null);
        s.newNote('plain');
      } else if (ctrl && !e.shiftKey && k === 'w') s.activeId && s.close(s.activeId);
      else if (ctrl && e.shiftKey && k === 't') {
        ui.setView(null);
        s.reopenClosed();
      } else if (ctrl && e.key === 'Tab') s.cycle(e.shiftKey ? -1 : 1);
      else if (ctrl && !e.shiftKey && k === 'p') {
        if (!s.switcherOpen) ui.setPalette(false);
        s.setSwitcher(!s.switcherOpen);
      } else if ((ctrl && e.shiftKey && k === 'p') || (ctrl && !e.shiftKey && k === 'k')) {
        if (!ui.paletteOpen) s.setSwitcher(false);
        ui.setPalette(!ui.paletteOpen);
      }
      else if (ctrl && e.shiftKey && k === 'f') ui.setView(ui.view === 'search' ? null : 'search');
      else if (ctrl && e.shiftKey && k === 'd' && settings.showToday) void openDaily();
      else if (ctrl && e.altKey && !e.shiftKey && e.key === 'Enter' && !dialogOpen) {
        if (!e.repeat) ui.toggleFocusMode();
      } else if (e.altKey && e.shiftKey && !ctrl && (e.code === 'KeyD' || e.code === 'KeyT') && !browsing && !dialogOpen)
        insertTimestamp(e.code === 'KeyD' ? 'date' : 'time');
      else if (ctrl && !e.shiftKey && (k === 'f' || k === 'h') && s.activeId && !browsing && !dialogOpen)
        ui.openFind(k === 'h' ? 'replace' : 'find', window.getSelection()?.toString() ?? '');
      else if (ctrl && !e.shiftKey && k === 'o') void openFiles();
      else if (ctrl && e.shiftKey && k === 's') void saveCopy(s.activeId);
      else if (ctrl && !e.shiftKey && k === 's') s.activeId && ui.setSaveDialog(s.activeId);
      else if (ctrl && e.shiftKey && k === 'h') s.activeId && ui.setHistory(s.activeId);
      else if (ctrl && e.key === ',') ui.setSettings(!ui.settingsOpen);
      else if (ctrl && e.key === '\\' && !ui.focusMode) settings.set({ showSidebar: !settings.showSidebar });
      else if (ctrl && !e.shiftKey && /^[1-9]$/.test(e.key)) {
        const id = e.key === '9' ? s.openIds.at(-1) : s.openIds[Number(e.key) - 1];
        if (id) {
          s.activate(id);
          ui.setView(null);
        }
      } else if (e.key === 'F2' && s.activeId && !browsing && !ui.focusMode) s.setRenaming({ id: s.activeId, where: settings.showTabs ? 'tab' : 'sidebar' });
      else if (e.key === 'Escape' && browsing && !dialogOpen && !s.switcherOpen && !ui.paletteOpen) ui.setView(null);
      else if (e.key === 'F5' || (ctrl && k === 'r')) {
        /* swallow browser reload */
      } else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}

function Toast() {
  const toast = useStore((s) => s.toast);
  if (!toast) return null;
  return (
    <div key={toast.id} className={`toast${toast.tone === 'error' ? ' error' : ''}`} role="status">
      {toast.text}
      {toast.action && (
        <button
          className="toast-action"
          onClick={() => {
            toast.action!.run();
            useStore.setState({ toast: null });
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  );
}

export default function App() {
  useGlobalShortcuts();
  const showSidebar = useSettings((s) => s.showSidebar);
  const showStatus = useSettings((s) => s.showStatus);
  const focusMode = useUi((s) => s.focusMode);
  return (
    <div className={`app${showStatus ? '' : ' no-status'}${focusMode ? ' focus-mode' : ''}`}>
      <TitleBar />
      <div className="main">
        {showSidebar && <Sidebar />}
        <Workspace />
      </div>
      {showStatus && <StatusBar />}
      <ContextMenu />
      <QuickSwitcher />
      <SettingsPanel />
      <ImportDialog />
      <SaveDialog />
      <BulkTagDialog />
      <Backlinks />
      <OcrDialog />
      <VersionHistory />
      <ConfirmDialog />
      <PromptDialog />
      <CompareDialog />
      <CommandPalette />
      <UpdateDialog />
      <ChangelogDialog />
      <Lightbox />
      <Toast />
    </div>
  );
}
