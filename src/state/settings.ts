import { create } from 'zustand';
import { ACCENTS, findFamily, type Mode, type Palette } from '../theme/themes';
import type { NoteFormat } from '../types';
import type { DateFormat, TimeFormat } from '../lib/time';
import { isTauri } from '../lib/platform';

export type ModePref = Mode | 'system';
export type SurfaceStyle = 'gradient' | 'plain';

export interface Settings {
  family: string;
  mode: ModePref;
  accent: string | null; // null = theme default
  pureBlack: boolean; // dark mode only
  sidebarStyle: SurfaceStyle;
  titlebarStyle: SurfaceStyle;
  statusStyle: SurfaceStyle;
  showTabs: boolean;
  showSidebar: boolean;
  showToolbar: boolean;
  showStatus: boolean;
  /** Sidebar entries people may not use. */
  showToday: boolean;
  showInbox: boolean;
  showRecent: boolean;
  /** Number badges in the sidebar (Open, Library, Trash…). */
  showCounts: boolean;
  /** Small archive button next to the close button on tabs and sidebar rows. */
  showQuickActions: boolean;
  tabColorStyle: 'background' | 'icon';
  /** Same choice for notes in the sidebar. */
  sidebarColorStyle: 'background' | 'icon';
  /** Sidebar groups: tinted background + outline, or outline only. */
  groupColorStyle: 'background' | 'outline';
  defaultFormat: NoteFormat;
  editorSize: number;
  /** Days before notes in Trash are deleted for good; 0 = never. */
  trashRetentionDays: number;
  markdownShortcuts: boolean;
  spellcheck: boolean;
  /** Ctrl+V pastes plain text by default (Ctrl+Shift+V does the opposite). */
  pastePlain: boolean;
  lineNumbers: boolean;
  /** Default for rich-text notes (lineNumbers is the plain-text default). */
  lineNumbersRich: boolean;
  wrapPlain: boolean;
  tabSize: number;
  /** Hours between automatic backups; 0 = off. */
  backupEveryHours: number;
  backupKeep: number;
  /** null = <data folder>\\backups */
  backupDir: string | null;
  /** Close button hides to the tray (null = ask the first time). */
  closeToTray: boolean | null;
  minimizeToTray: boolean;
  /** Look for a new version on start and every few hours. */
  autoCheckUpdates: boolean;
  captureEnabled: boolean;
  captureShortcut: string;
  ocrLanguage: string;
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  /** Per-mode colour overrides on top of the theme (Settings → Appearance → Custom colours). */
  customColors: { dark?: Partial<Palette>; light?: Partial<Palette> };
}

export const DEFAULT_SETTINGS: Settings = {
  family: 'scratch',
  mode: 'dark',
  accent: null,
  pureBlack: false,
  sidebarStyle: 'gradient',
  titlebarStyle: 'plain',
  statusStyle: 'gradient',
  showTabs: true,
  showSidebar: true,
  showToolbar: true,
  showStatus: true,
  showToday: true,
  showInbox: true,
  showRecent: true,
  showCounts: true,
  showQuickActions: true,
  tabColorStyle: 'background',
  sidebarColorStyle: 'icon',
  groupColorStyle: 'background',
  defaultFormat: 'rich',
  editorSize: 15,
  trashRetentionDays: 0,
  markdownShortcuts: true,
  spellcheck: true,
  pastePlain: false,
  lineNumbers: true,
  lineNumbersRich: false,
  wrapPlain: true,
  tabSize: 4,
  backupEveryHours: 24,
  backupKeep: 14,
  backupDir: null,
  closeToTray: null,
  minimizeToTray: false,
  autoCheckUpdates: true,
  captureEnabled: true,
  captureShortcut: 'Ctrl+Shift+Space',
  ocrLanguage: 'eng',
  dateFormat: 'long',
  timeFormat: '12',
  customColors: {},
};

const LOCAL_KEY = 'scratch.settings';
const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

export function resolveMode(pref: ModePref): Mode {
  return pref === 'system' ? (systemDark() ? 'dark' : 'light') : pref;
}

export function resolvePalette(s: Pick<Settings, 'family' | 'mode'>): { palette: Palette; mode: Mode } {
  const fam = findFamily(s.family);
  const wanted = resolveMode(s.mode);
  const palette = fam[wanted] ?? fam.dark ?? fam.light!;
  const mode: Mode = fam[wanted] ? wanted : fam.dark ? 'dark' : 'light';
  return { palette, mode };
}

function darken(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 255) * (1 - amount));
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')}`;
}

export function applySettings(s: Settings) {
  const { palette, mode } = resolvePalette(s);
  const root = document.documentElement;
  const p: Palette = { ...palette };
  const preset = s.accent ? ACCENTS.find((x) => x.id === s.accent) : undefined;
  if (preset) {
    const stops = mode === 'light' ? preset.stops.map((c) => darken(c, 0.28)) : preset.stops;
    [p.a1, p.a2, p.a3] = stops;
  }
  Object.assign(p, s.customColors?.[mode] ?? {});
  if (mode === 'dark' && s.pureBlack) {
    Object.assign(p, { bg0: '#000000', bg1: '#050506', bg2: '#0a0a0d', bg3: '#16161b' });
  }
  for (const [k, v] of Object.entries(p)) root.style.setProperty(`--${k}`, v);
  root.style.setProperty('--editor-size', `${s.editorSize}px`);
  root.dataset.mode = mode;
  root.dataset.sidebar = s.sidebarStyle;
  root.dataset.titlebar = s.titlebarStyle;
  root.dataset.status = s.statusStyle;
  root.dataset.tabcolor = s.tabColorStyle;
  root.dataset.rowcolor = s.sidebarColorStyle;
  root.dataset.groupcolor = s.groupColorStyle;
  root.dataset.black = String(mode === 'dark' && s.pureBlack);
  root.style.colorScheme = mode;
  root.style.background = p.bg0;
}

interface SettingsStore extends Settings {
  set: (patch: Partial<Settings>) => void;
}

let saveTimer: number | undefined;
function persist(s: Settings) {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(async () => {
    const json = JSON.stringify(s);
    if (isTauri) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('save_settings', { json }).catch((e) => console.error('settings not saved', e));
      // Let the other window (quick capture) pick up theme changes.
      const { emit } = await import('@tauri-apps/api/event');
      await emit('settings-changed').catch(() => {});
    } else {
      try {
        localStorage.setItem(LOCAL_KEY, json);
      } catch {
        /* preview only */
      }
    }
  }, 250);
}

const pick = (s: SettingsStore): Settings =>
  Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map((k) => [k, s[k as keyof Settings]])) as unknown as Settings;

export const useSettings = create<SettingsStore>((set, get) => ({
  ...DEFAULT_SETTINGS,
  set: (patch) => {
    set(patch);
    const next = pick(get());
    applySettings(next);
    persist(next);
  },
}));

/** Load saved settings before first render so the right theme paints immediately. */
export async function initSettings() {
  let raw: string | null = null;
  if (isTauri) {
    const { invoke } = await import('@tauri-apps/api/core');
    raw = await invoke<string | null>('load_settings').catch(() => null);
  } else {
    try {
      raw = localStorage.getItem(LOCAL_KEY);
    } catch {
      raw = null;
    }
  }
  let loaded: Partial<Settings> = {};
  try {
    if (raw) loaded = JSON.parse(raw);
  } catch {
    /* corrupt settings fall back to defaults */
  }
  const s: Settings = { ...DEFAULT_SETTINGS, ...loaded };
  useSettings.setState(s);
  applySettings(s);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    const cur = pick(useSettings.getState());
    if (cur.mode === 'system') applySettings(cur);
  });
}
