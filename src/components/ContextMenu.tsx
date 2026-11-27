import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { create } from "zustand";
import { Check, ChevronRight } from "lucide-react";
import { TAB_COLORS, type TabColor } from "../types";

export type MenuItem =
  | {
      kind?: "item";
      label: string;
      icon?: ReactNode;
      shortcut?: string;
      danger?: boolean;
      disabled?: boolean;
      onSelect: () => void;
    }
  | { kind: "sep" }
  | {
      kind: "colors";
      value: TabColor | null;
      onPick: (c: TabColor | null) => void;
    }
  | {
      kind: "sub";
      label: string;
      icon?: ReactNode;
      disabled?: boolean;
      items: MenuItem[];
    };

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

/** One menu panel, kept on screen. Submenus open on hover, to the right (or left if there's no room). */
function MenuPanel({
  x,
  y,
  items,
  flipX,
  sub,
}: {
  x: number;
  y: number;
  items: MenuItem[];
  flipX?: number;
  sub?: boolean;
}) {
  const hide = useMenu((s) => s.hide);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  const [child, setChild] = useState<{
    index: number;
    x: number;
    y: number;
    flipX: number;
  } | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    if (!ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const overflowsRight = x + r.width > window.innerWidth - 8;
    setPos({
      x: overflowsRight
        ? flipX !== undefined
          ? Math.max(8, flipX - r.width)
          : window.innerWidth - r.width - 8
        : x,
      y: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)),
    });
  }, [x, y, flipX, items]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const openSub = (index: number, el: HTMLElement) => {
    window.clearTimeout(timer.current);
    const r = el.getBoundingClientRect();
    setChild({ index, x: r.right + 2, y: r.top - 6, flipX: r.left - 2 });
  };

  return (
    <>
      <div
        ref={ref}
        className={`menu${sub ? " submenu" : ""}`}
        style={{ left: pos.x, top: pos.y }}
        role="menu"
        onContextMenu={(e) => e.preventDefault()}
      >
        {items.map((item, i) => {
          if (item.kind === "sep") return <div key={i} className="menu-sep" />;
          if (item.kind === "colors")
            return (
              <div
                key={i}
                className="menu-colors"
                onMouseEnter={() => setChild(null)}
              >
                <button
                  className={`swatch swatch-none${item.value === null ? " on" : ""}`}
                  title="No colour"
                  onClick={() => {
                    item.onPick(null);
                    hide();
                  }}
                />
                {TAB_COLORS.map((c) => (
                  <button
                    key={c}
                    className={`swatch${item.value === c ? " on" : ""}`}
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
          if (item.kind === "sub")
            return (
              <button
                key={i}
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={child?.index === i}
                className={`menu-item${child?.index === i ? " open" : ""}`}
                disabled={item.disabled}
                onMouseEnter={(e) => openSub(i, e.currentTarget)}
                onClick={(e) => openSub(i, e.currentTarget)}
              >
                <span className="menu-icon">{item.icon}</span>
                <span className="menu-label">{item.label}</span>
                <ChevronRight size={13} className="menu-chevron" />
              </button>
            );
          return (
            <button
              key={i}
              role="menuitem"
              className={`menu-item${item.danger ? " danger" : ""}`}
              disabled={item.disabled}
              onMouseEnter={() => {
                // A short grace period so moving diagonally into a submenu doesn't close it.
                window.clearTimeout(timer.current);
                if (child)
                  timer.current = window.setTimeout(() => setChild(null), 250);
              }}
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
      {child && items[child.index]?.kind === "sub" && (
        <MenuPanel
          key={child.index}
          x={child.x}
          y={child.y}
          flipX={child.flipX}
          items={
            (items[child.index] as Extract<MenuItem, { kind: "sub" }>).items
          }
          sub
        />
      )}
    </>
  );
}

export function ContextMenu() {
  const { open, hide } = useMenu();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) hide();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && hide();
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", hide);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", hide);
      window.removeEventListener("resize", hide);
    };
  }, [open, hide]);

  if (!open) return null;
  // `display: contents` wrapper: one element to test clicks against, for the menu and its submenus.
  return (
    <div ref={ref} style={{ display: "contents" }}>
      <MenuPanel
        key={`${open.x},${open.y}`}
        x={open.x}
        y={open.y}
        items={open.items}
      />
    </div>
  );
}
