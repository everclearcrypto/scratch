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

// Find & replace targets (rich or plain editor) by note id.
import type { FindQuery, FindStats } from './find';

export interface FindTarget {
  setQuery: (q: FindQuery | null) => FindStats;
  step: (dir: 1 | -1) => FindStats;
  replaceOne: (replacement: string) => FindStats;
  replaceAll: (replacement: string) => number;
  focus: () => void;
  /** Insert plain text at the cursor. */
  insertText: (text: string) => void;
}

const findTargets = new Map<string, FindTarget>();
export function registerFindTarget(id: string, t: FindTarget | null) {
  if (t) findTargets.set(id, t);
  else findTargets.delete(id);
}
export const getFindTarget = (id: string | null) => (id ? findTargets.get(id) : undefined);
