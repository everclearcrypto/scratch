import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles/global.css';
import './styles/chrome.css';
import './styles/editor.css';
import './styles/surfaces.css';
import './styles/library.css';
import App from './App';
import { initSettings } from './state/settings';
import { boot } from './persist/boot';

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);

async function start() {
  await initSettings();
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
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void start();
