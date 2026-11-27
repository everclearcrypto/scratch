import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { resolvePalette, useSettings } from '../state/settings';
import type { Palette } from '../theme/themes';

const KEYS: { key: keyof Palette; label: string }[] = [
  { key: 'a1', label: 'Gradient start' },
  { key: 'a2', label: 'Gradient middle' },
  { key: 'a3', label: 'Gradient end' },
  { key: 'bg0', label: 'Window' },
  { key: 'bg1', label: 'Sidebar & bars' },
  { key: 'bg2', label: 'Page' },
  { key: 'text', label: 'Text' },
];

/** Fine-tune the current theme's colours (stored separately for dark and light). */
export function CustomColors() {
  const s = useSettings();
  const [open, setOpen] = useState(false);
  const { mode } = resolvePalette(s);
  const overrides = s.customColors?.[mode] ?? {};
  const count = Object.keys(overrides).length;
  // What's showing right now (theme + accent + overrides).
  const current = (k: keyof Palette) => getComputedStyle(document.documentElement).getPropertyValue(`--${k}`).trim() || '#000000';
  const toHex = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#000000');

  return (
    <>
      <div className="sheet-label">
        Custom colours
        <button className="link-btn" onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide' : count ? `Edit (${count} changed)` : 'Customise'}
        </button>
      </div>
      {open && (
        <>
          <div className="color-grid">
            {KEYS.map(({ key, label }) => (
              <label key={key} className={`color-cell${key in overrides ? ' changed' : ''}`}>
                <input
                  type="color"
                  value={toHex(overrides[key] ?? current(key))}
                  onChange={(e) => s.set({ customColors: { ...s.customColors, [mode]: { ...overrides, [key]: e.target.value } } })}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
          <div className="setting-row">
            <span className="setting-hint">Applies to {mode} mode on top of the theme. Accent presets still work.</span>
            <button className="btn small ghost" disabled={!count} onClick={() => s.set({ customColors: { ...s.customColors, [mode]: {} } })}>
              <RotateCcw size={13} /> Reset
            </button>
          </div>
        </>
      )}
    </>
  );
}
