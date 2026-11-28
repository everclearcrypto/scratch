import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Focus, PanelLeft, Pin, Search, Settings } from 'lucide-react';
import { UpdatePill } from './UpdateDialog';
import { useStore } from '../state/store';
import { isTauri, nativeWindow } from '../lib/platform';
import { Logo } from './Logo';
import { useSettings } from '../state/settings';
import { useUi } from './uiStore';
import { navigateHistory, useNavigation } from '../state/navigation';

function WinButtons() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    let off: (() => void) | undefined;
    void nativeWindow.isMaximized().then(setMaximized);
    void nativeWindow.onResized(() => void nativeWindow.isMaximized().then(setMaximized)).then((f) => (off = f));
    return () => off?.();
  }, []);

  return (
    <div className="win-btns">
      <button className="win-btn" aria-label="Minimize" onClick={() => void nativeWindow.minimize()}>
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 5h10" stroke="currentColor" strokeWidth="1" /></svg>
      </button>
      <button className="win-btn" aria-label={maximized ? 'Restore' : 'Maximize'} onClick={() => void nativeWindow.toggleMaximize()}>
        {maximized ? (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
            <rect x="0.5" y="2.5" width="7" height="7" rx="1" />
            <path d="M2.5 2.5V1.5a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1" />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
            <rect x="0.5" y="0.5" width="9" height="9" rx="1.5" />
          </svg>
        )}
      </button>
      <button className="win-btn close" aria-label="Close" onClick={() => void nativeWindow.close()}>
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0.5 0.5l9 9M9.5 0.5l-9 9" stroke="currentColor" strokeWidth="1.1" /></svg>
      </button>
    </div>
  );
}

export function TitleBar() {
  const sidebarOpen = useSettings((s) => s.showSidebar);
  const setSettingsValue = useSettings((s) => s.set);
  const openSettings = useUi((s) => s.setSettings);
  const focusMode = useUi((s) => s.focusMode);
  const toggleFocusMode = useUi((s) => s.toggleFocusMode);
  const alwaysOnTop = useStore((s) => s.alwaysOnTop);
  const canBack = useNavigation((s) => s.canBack);
  const canForward = useNavigation((s) => s.canForward);
  const { setAlwaysOnTop, setSwitcher } = useStore.getState();

  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="brand" data-tauri-drag-region>
        <Logo size={20} />
        <span className="brand-name" data-tauri-drag-region>Scratch</span>
      </div>
      {!focusMode && <button
        className={`icon-btn${sidebarOpen ? '' : ' dim'}`}
        title="Toggle sidebar (Ctrl+\)"
        onClick={() => setSettingsValue({ showSidebar: !sidebarOpen })}
      >
        <PanelLeft size={16} />
      </button>}
      <div className="title-spacer" data-tauri-drag-region />
      <nav className="title-navigation" aria-label="Workspace navigation">
        <button className="icon-btn" title="Go back (Alt+Left)" aria-label="Go back" disabled={!canBack} onClick={() => navigateHistory(-1)}>
          <ArrowLeft size={16} />
        </button>
        <button className="icon-btn" title="Go forward (Alt+Right)" aria-label="Go forward" disabled={!canForward} onClick={() => navigateHistory(1)}>
          <ArrowRight size={16} />
        </button>
        <button className="search-pill" onClick={() => setSwitcher(true)}>
          <Search size={14} />
          <span>Jump to a note…</span>
          <kbd>Ctrl P</kbd>
        </button>
      </nav>
      <div className="title-spacer" data-tauri-drag-region />
      <UpdatePill />
      <button
        className={`icon-btn${focusMode ? ' on' : ''}`}
        title={focusMode ? 'Exit Focus mode (Ctrl+Alt+Enter)' : 'Enter Focus mode (Ctrl+Alt+Enter)'}
        aria-pressed={focusMode}
        onClick={toggleFocusMode}
      >
        <Focus size={16} />
      </button>
      <button
        className={`icon-btn pin-top${alwaysOnTop ? ' on' : ''}`}
        title={alwaysOnTop ? 'Always on top: on' : 'Keep window on top'}
        onClick={() => {
          setAlwaysOnTop(!alwaysOnTop);
          void nativeWindow.setAlwaysOnTop(!alwaysOnTop);
        }}
      >
        <Pin size={15} />
      </button>
      <button className="icon-btn" title="Settings (Ctrl+,)" onClick={() => openSettings(true)}>
        <Settings size={16} />
      </button>
      {isTauri && <WinButtons />}
      {!isTauri && <div style={{ width: 8 }} />}
    </header>
  );
}
