import { create } from 'zustand';

export type BrowserView = 'inbox' | 'library' | 'recent' | 'tags' | 'archive' | 'trash' | 'search' | 'conflicts' | 'collection' | 'group';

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
  focusMode: boolean;
  bulkTagIds: string[] | null;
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
  setView: (view: BrowserView | null, key?: string | null) => void;
  toggleFocusMode: () => void;
  setBulkTagIds: (ids: string[] | null) => void;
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
  focusMode: false,
  bulkTagIds: null,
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
  setView: (view, key = null) => set((s) => ({ view, viewKey: key, focusMode: view ? false : s.focusMode, bulkTagIds: null })),
  toggleFocusMode: () => set((s) => ({ focusMode: !s.focusMode })),
  setBulkTagIds: (ids) => set({ bulkTagIds: ids }),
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
