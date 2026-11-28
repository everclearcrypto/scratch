import { create } from 'zustand';
import { EMPTY_FILTER, type NoteFilter } from '../lib/collections';
import type { OcrImage } from '../lib/ocr';
import { useCollections } from '../state/collections';

export type BrowserView = 'inbox' | 'library' | 'recent' | 'tags' | 'archive' | 'trash' | 'search' | 'conflicts' | 'collection' | 'group' | 'groups';

export interface BrowserOptions {
  filter: NoteFilter;
  sort: 'updated' | 'created' | 'opened' | 'title';
  withArchived: boolean;
  withTrash: boolean;
}

const BROWSER_DEFAULTS: BrowserOptions = { filter: EMPTY_FILTER, sort: 'updated', withArchived: true, withTrash: false };

export interface ConfirmRequest {
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  /** Runs when the cancel button (not Esc / outside click) is chosen. */
  onCancel?: () => void;
}

export interface PromptRequest {
  title: string;
  label: string;
  initial?: string;
  confirmLabel: string;
  /** Accept an empty value (e.g. clearing a label). */
  allowEmpty?: boolean;
  onSubmit: (value: string) => void;
}

/** Transient UI state that is never persisted. */
export const useUi = create<{
  settingsOpen: boolean;
  importOpen: boolean;
  /** Library-style list shown in place of the editor; null = editing. */
  view: BrowserView | null;
  /** Tag name, collection ID, or group ID, depending on the view. */
  viewKey: string | null;
  browserOptions: BrowserOptions;
  focusMode: boolean;
  bulkTagIds: string[] | null;
  bulkTagMode: 'add' | 'remove';
  noteLinkSourceId: string | null;
  appendRequests: string[];
  backlinksId: string | null;
  ocrImage: OcrImage | null;
  /** Note whose Save to Library / tags dialog is open. */
  saveDialogId: string | null;
  /** Note whose tags are being edited in place (tag bar under the toolbar). */
  tagEditId: string | null;
  changelogOpen: boolean;
  /** Note whose version history is open. */
  historyId: string | null;
  /** Find bar: closed, find only, or find + replace. `seed` prefills the search. */
  find: { mode: 'find' | 'replace'; seed: string; nonce: number } | null;
  confirm: ConfirmRequest | null;
  prompt: PromptRequest | null;
  /** Conflict copy being compared with its original. */
  compareId: string | null;
  paletteOpen: boolean;
  /** Note shown on the right in split view. */
  splitId: string | null;
  /** Image shown full size. */
  lightbox: string | null;
  setSettings: (open: boolean) => void;
  setImport: (open: boolean) => void;
  setView: (view: BrowserView | null, key?: string | null, options?: BrowserOptions) => void;
  setBrowserOptions: (patch: Partial<BrowserOptions>) => void;
  setBrowserFilter: (patch: Partial<NoteFilter>) => void;
  toggleFocusMode: () => void;
  setBulkTagIds: (ids: string[] | null, mode?: 'add' | 'remove') => void;
  setNoteLinkSource: (id: string | null) => void;
  queueAppendRequest: (id: string) => void;
  finishAppendRequest: (id: string) => void;
  setBacklinks: (id: string | null) => void;
  setOcrImage: (source: OcrImage | null) => void;
  setSaveDialog: (id: string | null) => void;
  setTagEdit: (id: string | null) => void;
  setChangelog: (open: boolean) => void;
  setHistory: (id: string | null) => void;
  openFind: (mode: 'find' | 'replace', seed?: string) => void;
  closeFind: () => void;
  ask: (req: ConfirmRequest | null) => void;
  askText: (req: PromptRequest | null) => void;
  setCompare: (id: string | null) => void;
  setPalette: (open: boolean) => void;
  setSplit: (id: string | null) => void;
  setLightbox: (src: string | null) => void;
}>((set) => ({
  settingsOpen: false,
  importOpen: false,
  view: null,
  viewKey: null,
  browserOptions: BROWSER_DEFAULTS,
  focusMode: false,
  bulkTagIds: null,
  bulkTagMode: 'add',
  noteLinkSourceId: null,
  appendRequests: [],
  backlinksId: null,
  ocrImage: null,
  saveDialogId: null,
  tagEditId: null,
  changelogOpen: false,
  historyId: null,
  find: null,
  confirm: null,
  prompt: null,
  compareId: null,
  paletteOpen: false,
  splitId: null,
  lightbox: null,
  setSettings: (open) => set({ settingsOpen: open }),
  setImport: (open) => set({ importOpen: open }),
  setView: (view, key = null, options) => set((s) => {
    if (s.view === view && s.viewKey === key && !options && !(view && s.focusMode)) return s;
    const saved = view === 'collection' ? useCollections.getState().list.find((c) => c.id === key)?.filter : undefined;
    const filter = saved ?? (view === 'library' && key ? { ...EMPTY_FILTER, tags: [key] } : EMPTY_FILTER);
    return {
      view, viewKey: key, focusMode: view ? false : s.focusMode, bulkTagIds: null,
      browserOptions: options ?? { ...BROWSER_DEFAULTS, filter },
    };
  }),
  setBrowserOptions: (patch) => set((s) => ({ browserOptions: { ...s.browserOptions, ...patch } })),
  setBrowserFilter: (patch) => set((s) => ({ browserOptions: { ...s.browserOptions, filter: { ...s.browserOptions.filter, ...patch } } })),
  toggleFocusMode: () => set((s) => ({ focusMode: !s.focusMode })),
  setBulkTagIds: (ids, mode = 'add') => set({ bulkTagIds: ids, bulkTagMode: mode }),
  setNoteLinkSource: (id) => set({ noteLinkSourceId: id }),
  queueAppendRequest: (id) => set((s) => s.appendRequests.includes(id) ? s : { appendRequests: [...s.appendRequests, id] }),
  finishAppendRequest: (id) => set((s) => ({ appendRequests: s.appendRequests.filter((request) => request !== id) })),
  setBacklinks: (id) => set({ backlinksId: id }),
  setOcrImage: (source) => set({ ocrImage: source }),
  setSaveDialog: (id) => set({ saveDialogId: id }),
  setTagEdit: (id) => set({ tagEditId: id }),
  setChangelog: (open) => set({ changelogOpen: open }),
  setHistory: (id) => set({ historyId: id }),
  openFind: (mode, seed = '') => set({ find: { mode, seed, nonce: Date.now() } }),
  closeFind: () => set({ find: null }),
  ask: (req) => set({ confirm: req }),
  askText: (req) => set({ prompt: req }),
  setCompare: (id) => set({ compareId: id }),
  setPalette: (open) => set({ paletteOpen: open }),
  setSplit: (id) => set({ splitId: id }),
  setLightbox: (src) => set({ lightbox: src }),
}));
