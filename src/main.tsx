import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles/global.css';
import './styles/chrome.css';
import './styles/editor.css';
import './styles/surfaces.css';
import './styles/groups.css';
import './styles/library.css';
import './styles/capture.css';
import App from './App';
import { CaptureApp } from './capture/CaptureApp';
import { initSettings } from './state/settings';
import { boot } from './persist/boot';
import { isTauri } from './lib/platform';
import { startUpdateChecks } from './persist/updates';
import { startNavigation } from './state/navigation';

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);

async function windowLabel(): Promise<string> {
  if (!isTauri) return new URLSearchParams(location.search).has('capture') ? 'capture' : 'main';
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow().label;
}

async function start() {
  await initSettings();
  // The same page serves both windows; the quick-capture window is minimal.
  if ((await windowLabel()) === 'capture') {
    root.render(
      <React.StrictMode>
        <CaptureApp />
      </React.StrictMode>,
    );
    return;
  }
  try {
    await boot();
  } catch (e) {
    // Never start with an empty workspace silently: that could look like data loss.
    root.render(
      <div className="fatal">
        <h1>Scratch couldn't open your notes</h1>
        <p>Your notes have not been changed. Details:</p>
        <pre>{String(e)}</pre>
      </div>,
    );
    return;
  }
  startNavigation();
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
  startUpdateChecks();
  // Startup timing (inspected by the performance script).
  requestAnimationFrame(() => performance.mark('scratch-ready'));
}

void start();
