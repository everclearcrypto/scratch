import { create } from 'zustand';
import type { JSONContent } from '@tiptap/react';
import { isTauri } from '../lib/platform';
import { backend } from '../persist/backend';
import { ensureLoaded } from '../persist/boot';
import { flushEditors } from '../editor/editorRegistry';
import { displayTitle, newId } from '../lib/notes';
import { fillDoc, fillText } from '../lib/templates';
import { docToText } from '../lib/convert';
import { useStore } from './store';
import { useSettings } from './settings';
import { useUi } from '../components/uiStore';
import type { NoteFormat } from '../types';

// Optional note templates, stored per library (kv "templates"). Never part of
// the normal new-note flow; only used when picked.

export interface Template {
  id: string;
  name: string;
  format: NoteFormat;
  /** Rich: JSON document; plain: the text. */
  content: string;
}

export const useTemplates = create<{ list: Template[] }>(() => ({ list: [] }));

async function persist(list: Template[]) {
  useTemplates.setState({ list });
  if (isTauri) await backend.setKv('templates', JSON.stringify(list));
}

export async function loadTemplates() {
  if (!isTauri) return;
  try {
    const raw = await backend.getKv('templates');
    useTemplates.setState({ list: raw ? JSON.parse(raw) : [] });
  } catch {
    useTemplates.setState({ list: [] });
  }
}

/** Ask for a name, then store the note's current content as a template. */
export async function saveAsTemplate(noteId: string) {
  flushEditors();
  await ensureLoaded(noteId);
  const n = useStore.getState().notes[noteId];
  if (!n) return;
  useUi.getState().askText({
    title: 'Save as template',
    label: 'Template name (tip: {{date}}, {{time}} and {{weekday}} are filled in when used)',
    initial: displayTitle(n),
    confirmLabel: 'Save template',
    onSubmit: (name) => {
      const content = n.format === 'rich' ? JSON.stringify(n.rich) : n.plain;
      void persist([...useTemplates.getState().list, { id: newId(), name, format: n.format, content }]).then(() =>
        useStore.getState().showToast(`Saved template “${name}”`),
      );
    },
  });
}

export function newFromTemplate(id: string) {
  const t = useTemplates.getState().list.find((x) => x.id === id);
  if (!t) return;
  const { dateFormat, timeFormat } = useSettings.getState();
  const now = new Date();
  useUi.getState().setView(null);
  if (t.format === 'plain') {
    const text = fillText(t.content, now, dateFormat, timeFormat);
    useStore.getState().addNotes([{ title: null, format: 'plain', rich: null, plain: text }]);
  } else {
    const doc = fillDoc(JSON.parse(t.content) as JSONContent, now, dateFormat, timeFormat);
    useStore.getState().addNotes([{ title: null, format: 'rich', rich: doc, plain: docToText(doc) }]);
  }
}

export async function renameTemplate(id: string, name: string) {
  await persist(useTemplates.getState().list.map((t) => (t.id === id ? { ...t, name } : t)));
}

export async function deleteTemplate(id: string) {
  await persist(useTemplates.getState().list.filter((t) => t.id !== id));
}
