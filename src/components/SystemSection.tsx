import { useEffect, useState } from 'react';
import { ArrowUpCircle, Keyboard, RefreshCw, Sparkles, Zap } from 'lucide-react';
import { checkForUpdates, useUpdates } from '../persist/updates';
import { useSettings } from '../state/settings';
import { isTauri } from '../lib/platform';
import { formatDate, formatTime, type DateFormat, type TimeFormat } from '../lib/time';
import { registerCaptureShortcut } from '../persist/system';
import { ClipperSection } from './ClipperSection';
import { OcrSettings } from './Ocr';
import { useUi } from './uiStore';

async function autostart() {
  return import('@tauri-apps/plugin-autostart');
}

/** e.code → key name the shortcut parser understands. */
function keyName(code: string): string | null {
  if (/^(Control|Shift|Alt|Meta|OS)(Left|Right)?$/.test(code)) return null;
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code; // Space, F1…F24, Backquote, Slash, …
}

function ShortcutRecorder({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [recording, setRecording] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  return (
    <button
      className={`shortcut-rec${recording ? ' on' : ''}`}
      onClick={() => {
        setRecording(true);
        setHint(null);
      }}
      onBlur={() => setRecording(false)}
      onKeyDown={(e) => {
        if (!recording) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') return setRecording(false);
        const key = keyName(e.code);
        if (!key) return;
        if (!e.ctrlKey && !e.altKey && !e.metaKey) {
          setHint('Include Ctrl, Alt or Win so normal typing is never captured');
          return;
        }
        const parts = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super', key].filter(Boolean);
        onChange(parts.join('+'));
        setRecording(false);
      }}
    >
      <Keyboard size={14} />
      {recording ? 'Press the new shortcut…' : value}
      {hint && <small>{hint}</small>}
    </button>
  );
}

export function SystemSection() {
  const s = useSettings();
  const [auto, setAuto] = useState<boolean | null>(null);
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const now = new Date();

  useEffect(() => {
    if (isTauri) void autostart().then((a) => a.isEnabled()).then(setAuto).catch(() => setAuto(null));
  }, []);

  const setShortcut = async (patch: Partial<typeof s>) => {
    s.set(patch);
    setShortcutError(isTauri ? await registerCaptureShortcut() : null);
  };

  return (
    <>
      <div className="sheet-label first">Quick capture</div>
      <p className="setting-hint">A small always-on-top note you can pop up from any app, even mid-game. Esc saves it and puts you back where you were.</p>
      <div className="setting-row">
        <span>Shortcut</span>
        <ShortcutRecorder value={s.captureShortcut} onChange={(v) => void setShortcut({ captureShortcut: v })} />
      </div>
      {shortcutError && <p className="import-error">{shortcutError}</p>}
      <div className="toggle-pair">
        <button
          role="switch"
          aria-checked={s.captureEnabled}
          className="toggle-row"
          onClick={() => void setShortcut({ captureEnabled: !s.captureEnabled })}
        >
          <span className="toggle-text">
            <span>Shortcut enabled</span>
            <small>Also available from the tray icon</small>
          </span>
          <span className={`switch${s.captureEnabled ? ' on' : ''}`}>
            <i />
          </span>
        </button>
      </div>
      <button
        className="btn wide"
        disabled={!isTauri}
        onClick={() => void import('@tauri-apps/api/core').then((c) => c.invoke('open_capture'))}
      >
        <Zap size={16} /> Try quick capture
      </button>

      <div className="sheet-label">Windows</div>
      <button
        role="switch"
        aria-checked={!!auto}
        className="toggle-row"
        disabled={auto === null}
        onClick={async () => {
          const a = await autostart();
          if (auto) await a.disable();
          else await a.enable();
          setAuto(await a.isEnabled());
        }}
      >
        <span className="toggle-text">
          <span>Start with Windows</span>
          <small>Starts quietly in the tray, so quick capture is always ready</small>
        </span>
        <span className={`switch${auto ? ' on' : ''}`}>
          <i />
        </span>
      </button>
      <div className="setting-row">
        <span>Close button</span>
        <select
          value={s.closeToTray === null ? 'ask' : s.closeToTray ? 'tray' : 'quit'}
          onChange={(e) => s.set({ closeToTray: e.target.value === 'ask' ? null : e.target.value === 'tray' })}
        >
          <option value="tray">Keep running in the tray</option>
          <option value="quit">Quit Scratch</option>
          <option value="ask">Ask me</option>
        </select>
      </div>
      <button role="switch" aria-checked={s.minimizeToTray} className="toggle-row" onClick={() => s.set({ minimizeToTray: !s.minimizeToTray })}>
        <span className="toggle-text">
          <span>Minimise to the tray</span>
          <small>Hide from the taskbar when minimised</small>
        </span>
        <span className={`switch${s.minimizeToTray ? ' on' : ''}`}>
          <i />
        </span>
      </button>
      <p className="setting-hint">Exit Scratch completely from the tray icon's menu.</p>

      <div className="sheet-label">Timestamps</div>
      <p className="setting-hint">Alt+Shift+D inserts the date, Alt+Shift+T the time (or use the clock in the toolbar).</p>
      <div className="setting-row">
        <span>Date</span>
        <select value={s.dateFormat} onChange={(e) => s.set({ dateFormat: e.target.value as DateFormat })}>
          {(['long', 'iso', 'us', 'weekday'] as DateFormat[]).map((f) => (
            <option key={f} value={f}>
              {formatDate(now, f)}
            </option>
          ))}
        </select>
      </div>
      <div className="setting-row">
        <span>Time</span>
        <select value={s.timeFormat} onChange={(e) => s.set({ timeFormat: e.target.value as TimeFormat })}>
          {(['12', '24'] as TimeFormat[]).map((f) => (
            <option key={f} value={f}>
              {formatTime(now, f)}
            </option>
          ))}
        </select>
      </div>

      <ClipperSection />

      <OcrSettings />

      <UpdatesSection />
    </>
  );
}

function UpdatesSection() {
  const s = useSettings();
  const u = useUpdates();
  const checking = u.status === 'checking';
  return (
    <>
      <div className="sheet-label">Updates</div>
      <div className="setting-row">
        <span>
          Scratch {u.current ?? ''}
          <small className="setting-hint update-state">
            {u.status === 'available' || u.status === 'downloading' || u.status === 'installing'
              ? `Version ${u.version} is available`
              : u.status === 'current'
                ? `Up to date${u.lastChecked ? ` · checked ${new Date(u.lastChecked).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}`
                : u.status === 'error'
                  ? u.error
                  : 'Updates come from the Scratch page on GitHub'}
          </small>
        </span>
        {u.status === 'available' ? (
          <button className="btn small primary" onClick={() => u.setDialog(true)}>
            <ArrowUpCircle size={14} /> See what's new
          </button>
        ) : (
          <button className="btn small" disabled={!isTauri || checking} onClick={() => void checkForUpdates(true)}>
            <RefreshCw size={14} className={checking ? 'spin' : ''} /> {checking ? 'Checking…' : 'Check now'}
          </button>
        )}
      </div>
      <button role="switch" aria-checked={s.autoCheckUpdates} className="toggle-row" onClick={() => s.set({ autoCheckUpdates: !s.autoCheckUpdates })}>
        <span className="toggle-text">
          <span>Check for updates automatically</span>
          <small>On start and every few hours. Nothing installs without your click.</small>
        </span>
        <span className={`switch${s.autoCheckUpdates ? ' on' : ''}`}>
          <i />
        </span>
      </button>
      <button
        className="btn wide"
        onClick={() => {
          useUi.getState().setSettings(false);
          useUi.getState().setChangelog(true);
        }}
      >
        <Sparkles size={16} /> What's new in Scratch
      </button>
    </>
  );
}
