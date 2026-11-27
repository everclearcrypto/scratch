import { useEffect, useMemo, useRef, useState } from 'react';
import { Command as CommandIcon, CornerDownLeft } from 'lucide-react';
import { allCommands, matchCommands } from '../lib/commands';
import { useUi } from './uiStore';

/** Ctrl+Shift+P / Ctrl+K: run any action by typing its name. */
export function CommandPalette() {
  const open = useUi((s) => s.paletteOpen);
  // Mounted fresh on every open, so the query and selection always start empty.
  return open ? <PaletteBody /> : null;
}

function PaletteBody() {
  const close = () => useUi.getState().setPalette(false);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Commands are built once per open (they read the current note/settings).
  const cmds = useMemo(() => allCommands(), []);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const results = useMemo(() => matchCommands(cmds, q).slice(0, 60), [cmds, q]);

  useEffect(() => {
    list.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const run = (i: number) => {
    const c = results[i];
    if (!c) return;
    close();
    // After the palette closes, so focus returns to the note first.
    requestAnimationFrame(() => c.run());
  };

  return (
    <div className="overlay" onMouseDown={close}>
      <div className="switcher palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="switcher-input">
          <CommandIcon size={16} />
          <input
            ref={input}
            value={q}
            placeholder="Type a command…"
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close();
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSel((i) => Math.min(results.length - 1, i + 1));
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSel((i) => Math.max(0, i - 1));
              }
              if (e.key === 'Enter') run(sel);
            }}
          />
        </div>
        <div className="switcher-list" ref={list}>
          {results.map((c, i) => (
            <button key={c.id} className={`switcher-row${i === sel ? ' sel' : ''}`} onMouseMove={() => i !== sel && setSel(i)} onClick={() => run(i)}>
              <span className="pal-group">{c.group}</span>
              <span className="sw-main">
                <span className="sw-title">{c.label}</span>
              </span>
              {c.shortcut && <kbd>{c.shortcut}</kbd>}
              {i === sel && <CornerDownLeft size={13} className="sw-enter" />}
            </button>
          ))}
          {results.length === 0 && <div className="switcher-empty">No matching commands</div>}
        </div>
      </div>
    </div>
  );
}
