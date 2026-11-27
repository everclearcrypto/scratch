import { create } from 'zustand';

export type BrowserView = 'inbox' | 'library' | 'recent' | 'tags' | 'archive' | 'trash' | 'search';

/** Transient UI state that is never persisted. */
export const useUi = create<{
  settingsOpen: boolean;
  importOpen: boolean;
  /** Library-style list shown in place of the editor; null = editing. */
  view: BrowserView | null;
  /** Tag filter applied when the Library view opens (from the Tags view). */
  viewTag: string | null;
  /** Note whose Save to Library / tags dialog is open. */
  saveDialogId: string | null;
  /** Note whose version history is open. */
  historyId: string | null;
  setSettings: (open: boolean) => void;
  setImport: (open: boolean) => void;
  setView: (view: BrowserView | null, tag?: string | null) => void;
  setSaveDialog: (id: string | null) => void;
  setHistory: (id: string | null) => void;
}>((set) => ({
  settingsOpen: false,
  importOpen: false,
  view: null,
  viewTag: null,
  saveDialogId: null,
  historyId: null,
  setSettings: (open) => set({ settingsOpen: open }),
  setImport: (open) => set({ importOpen: open }),
  setView: (view, tag = null) => set({ view, viewTag: tag }),
  setSaveDialog: (id) => set({ saveDialogId: id }),
  setHistory: (id) => set({ historyId: id }),
}));
