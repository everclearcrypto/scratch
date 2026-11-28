import type { JSONContent } from '@tiptap/core';
import { useUi } from '../components/uiStore';
import { getFindTarget, useEditors } from '../editor/editorRegistry';
import { flushRequired } from '../persist/autosave';
import { backend } from '../persist/backend';
import { useLibraries } from '../state/libraries';
import { useStore } from '../state/store';
import { noteHref, noteLinkPattern, parseNoteLink } from './noteLinkSyntax';
import { displayTitle } from './notes';
import { isTauri } from './platform';

const libraryId = () => useLibraries.getState().active;

export async function copyNoteLink(id: string) {
  const { showToast } = useStore.getState();
  try {
    await navigator.clipboard.writeText(noteHref(libraryId(), id));
    showToast('Note link copied');
  } catch {
    showToast('Could not copy the note link', 'error');
  }
}

export function insertNoteLink(sourceId: string, targetId: string) {
  const s = useStore.getState();
  const target = s.notes[targetId];
  if (s.activeId !== sourceId || !target || target.status === 'trashed') return;
  const href = noteHref(libraryId(), targetId);
  const editor = useEditors.getState().map[sourceId];
  if (editor && !editor.isDestroyed) {
    const chain = editor.chain().focus();
    if (editor.state.selection.empty) {
      chain.insertContent({ type: 'text', text: displayTitle(target), marks: [{ type: 'link', attrs: { href } }] }).run();
    } else {
      chain.setLink({ href }).run();
    }
  } else {
    getFindTarget(sourceId)?.insertText(href);
  }
}

export function openNoteLink(href: string) {
  const target = parseNoteLink(href);
  if (!target) return;
  const s = useStore.getState();
  if (target.library !== libraryId()) {
    s.showToast('This link belongs to a different library', 'error');
    return;
  }
  const note = s.notes[target.id];
  if (!note) {
    s.showToast('Linked note is unavailable', 'error');
    return;
  }
  if (note.status === 'trashed') {
    s.showToast('Linked note is in the Trash', undefined, { label: 'Show Trash', run: () => useUi.getState().setView('trash') });
    return;
  }
  useUi.getState().setView(null);
  s.activate(note.id);
}

function richLinksTo(node: JSONContent | null, targets: Set<string>): boolean {
  return !!node && (
    !!node.marks?.some((mark) => mark.type === 'link' && targets.has(mark.attrs?.href)) ||
    !!node.content?.some((child) => richLinksTo(child, targets))
  );
}

export async function backlinkSources(ids: string[]): Promise<string[]> {
  if (isTauri) {
    await flushRequired();
    return backend.listBacklinks(ids);
  }
  await flushRequired();
  const targets = new Set(ids.map((id) => noteHref(libraryId(), id)));
  return Object.values(useStore.getState().notes)
    .filter((note) => note.status !== 'trashed' && (note.format === 'rich'
      ? richLinksTo(note.rich, targets)
      : Array.from(note.plain.matchAll(noteLinkPattern())).some(([href]) => targets.has(href))))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((note) => note.id);
}
