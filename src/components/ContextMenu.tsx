import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { Check } from 'lucide-react';
import { TAB_COLORS, type TabColor } from '../types';

export type MenuItem =
  | { kind?: 'item'; label: string; icon?: ReactNode; shortcut?: string; danger?: boolean; disabled?: boolean; onSelect: () => void }
  | { kind: 'sep' }
  | { kind: 'colors'; value: TabColor | null; onPick: (c: TabColor | null) => void };

interface MenuState {
  open: { x: number; y: number; items: MenuItem[] } | null;
  show: (x: number, y: number, items: MenuItem[]) => void;
  hide: () => void;
}

export const useMenu = create<MenuState>((set) => ({
  open: null,
  show: (x, y, items) => set({ open: { x, y, items } }),
  hide: () => set({ open: null }),
}));

export function ContextMenu() {
  const { open, hide } = useMenu();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos({
      x: Math.min(open.x, window.innerWidth - r.width - 8),
      y: Math.min(open.y, window.innerHeight - r.height - 8),
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) hide();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && hide();
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', hide);
    window.addEventListener('resize', hide);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', hide);
      window.removeEventListener('resize', hide);
    };
  }, [open, hide]);

  if (!open) return null;
  return (
    <div ref={ref} className="menu" style={{ left: pos.x, top: pos.y }} role="menu" onContextMenu={(e) => e.preventDefault()}>
      {open.items.map((item, i) => {
        if (item.kind === 'sep') return <div key={i} className="menu-sep" />;
        if (item.kind === 'colors')
          return (
            <div key={i} className="menu-colors">
              <button
                className={`swatch swatch-none${item.value === null ? ' on' : ''}`}
                title="No colour"
                onClick={() => {
                  item.onPick(null);
                  hide();
                }}
              />
              {TAB_COLORS.map((c) => (
                <button
                  key={c}
                  className={`swatch${item.value === c ? ' on' : ''}`}
                  style={{ background: `var(--tab-${c})` }}
                  title={c}
                  onClick={() => {
                    item.onPick(c);
                    hide();
                  }}
                >
                  {item.value === c && <Check size={11} strokeWidth={3} />}
                </button>
              ))}
            </div>
          );
        return (
          <button
            key={i}
            role="menuitem"
            className={`menu-item${item.danger ? ' danger' : ''}`}
            disabled={item.disabled}
            onClick={() => {
              hide();
              item.onSelect();
            }}
          >
            <span className="menu-icon">{item.icon}</span>
            <span className="menu-label">{item.label}</span>
            {item.shortcut && <kbd>{item.shortcut}</kbd>}
          </button>
        );
      })}
    </div>
  );
}
