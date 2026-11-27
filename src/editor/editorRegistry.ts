import { create } from 'zustand';
import type { Editor } from '@tiptap/core';

/** Live TipTap editors by note id, so the toolbar can drive the active one. */
export const useEditors = create<{
  map: Record<string, Editor>;
  register: (id: string, editor: Editor | null) => void;
}>((set) => ({
  map: {},
  register: (id, editor) =>
    set((s) => {
      const map = { ...s.map };
      if (editor) map[id] = editor;
      else delete map[id];
      return { map };
    }),
}));

// Editors debounce their writes into the store. Before quitting we push any
// pending edit through immediately.
const flushers = new Map<string, () => void>();

export function registerFlusher(id: string, fn: (() => void) | null) {
  if (fn) flushers.set(id, fn);
  else flushers.delete(id);
}

export function flushEditors() {
  for (const fn of flushers.values()) fn();
}
