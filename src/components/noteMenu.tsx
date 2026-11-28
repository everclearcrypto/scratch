import { Columns2, LayoutTemplate, Archive, BookMarked, ClipboardCopy, Copy, CopyPlus, FileCode, FileType2, StickyNote, Pencil, Pin, PinOff, X, XCircle, ArrowRightToLine, Layers, FileDown, History, Tag, Trash2, Hash, Link, Link2 } from 'lucide-react';
import { useStore } from '../state/store';
import { copyNoteAs, requestConvert, saveCopy } from '../lib/actions';
import { saveAsTemplate } from '../state/templates';
import type { MenuItem } from './ContextMenu';
import { useUi } from './uiStore';
import { useSettings } from '../state/settings';
import { showsLineNumbers } from '../lib/notes';
import { addDividerAfter, groupSubmenu } from './groupMenu';
import { SeparatorHorizontal } from 'lucide-react';
import { copyNoteLink } from '../lib/noteLinks';
import { requestCaptureDestination } from '../lib/captureAppend';
import { isTauri } from '../lib/platform';

const I = 15;

/** Show the note and open its tag editor (under the toolbar). */
export function editTags(id: string) {
  const s = useStore.getState();
  const ui = useUi.getState();
  if (ui.splitId === id) ui.setSplit(null);
  s.activate(id);
  ui.setView(null);
  ui.setTagEdit(id);
}

/** Right-click menu shared by tabs and sidebar rows. */
export function noteMenu(id: string, where: 'tab' | 'sidebar'): MenuItem[] {
  const s = useStore.getState();
  const ui = useUi.getState();
  const n = s.notes[id];
  if (!n) return [];
  const idx = s.openIds.indexOf(id);
  const closable = (ids: string[]) => ids.filter((x) => !s.notes[x]?.pinned);
  const others = closable(s.openIds.filter((x) => x !== id));
  const right = closable(s.openIds.slice(idx + 1));
  const inLibrary = n.status === 'library';

  return [
    { label: 'Rename', icon: <Pencil size={I} />, shortcut: 'F2', onSelect: () => s.setRenaming({ id, where }) },
    {
      label: n.pinned ? 'Unpin' : 'Pin',
      icon: n.pinned ? <PinOff size={I} /> : <Pin size={I} />,
      onSelect: () => s.togglePin(id),
    },
    { kind: 'colors', value: n.color, onPick: (c) => s.setColor(id, c) },
    groupSubmenu(id),
    ...(where === 'sidebar' ? [{ label: 'Add divider below', icon: <SeparatorHorizontal size={I} />, onSelect: () => addDividerAfter(id) }] : []),
    {
      label: ui.splitId === id ? 'Close split view' : 'Open in split view',
      icon: <Columns2 size={I} />,
      disabled: s.openIds.length < 2 && ui.splitId !== id,
      onSelect: () => {
        if (ui.splitId === id) return ui.setSplit(null);
        // Show it on the right; if it's the main note, put a neighbour on the left.
        if (s.activeId === id) {
          const other = s.openIds.find((x) => x !== id);
          if (other) s.activate(other);
        }
        ui.setSplit(id);
      },
    },
    { kind: 'sep' },
    { label: 'Tags…', icon: <Tag size={I} />, onSelect: () => editTags(id) },
    {
      label: showsLineNumbers(n, useSettings.getState()) ? 'Hide line numbers' : 'Show line numbers',
      icon: <Hash size={I} />,
      onSelect: () => s.setLineNumbers(id, !showsLineNumbers(n, useSettings.getState())),
    },
    {
      label: inLibrary ? 'Title & tags…' : 'Save to Library…',
      icon: <BookMarked size={I} />,
      shortcut: 'Ctrl+S',
      onSelect: () => ui.setSaveDialog(id),
    },
    { label: 'Version history…', icon: <History size={I} />, shortcut: 'Ctrl+Shift+H', onSelect: () => ui.setHistory(id) },
    { label: 'Copy note link', icon: <Link size={I} />, onSelect: () => void copyNoteLink(id) },
    { label: 'Linked from…', icon: <Link2 size={I} />, onSelect: () => ui.setBacklinks(id) },
    ...(isTauri && n.status === 'scratch' ? [{ label: 'Append to a note…', icon: <Layers size={I} />, onSelect: () => requestCaptureDestination(id) }] : []),
    { label: 'Save a copy as file…', icon: <FileDown size={I} />, shortcut: 'Ctrl+Shift+S', onSelect: () => void saveCopy(id) },
    { label: 'Duplicate', icon: <CopyPlus size={I} />, disabled: !n.loaded, onSelect: () => s.duplicate(id) },
    { label: 'Save as template…', icon: <LayoutTemplate size={I} />, onSelect: () => void saveAsTemplate(id) },
    { label: 'Copy with formatting', icon: <ClipboardCopy size={I} />, onSelect: () => void copyNoteAs(id, 'formatted') },
    { label: 'Copy as Markdown', icon: <FileCode size={I} />, onSelect: () => void copyNoteAs(id, 'markdown') },
    { label: 'Copy as plain text', icon: <Copy size={I} />, onSelect: () => void copyNoteAs(id, 'plain') },
    n.format === 'rich'
      ? { label: 'Convert to plain text…', icon: <FileType2 size={I} />, onSelect: () => requestConvert(id, 'plain') }
      : { label: 'Convert to rich text', icon: <StickyNote size={I} />, onSelect: () => requestConvert(id, 'rich') },
    { kind: 'sep' },
    { label: 'Close', icon: <X size={I} />, shortcut: 'Ctrl+W', onSelect: () => s.close(id) },
    { label: 'Close others', icon: <Layers size={I} />, disabled: !others.length, onSelect: () => s.closeMany(others) },
    { label: 'Close to the right', icon: <ArrowRightToLine size={I} />, disabled: !right.length, onSelect: () => s.closeMany(right) },
    { label: 'Close all', icon: <XCircle size={I} />, onSelect: () => s.closeMany(closable(s.openIds)) },
    { kind: 'sep' },
    { label: 'Archive', icon: <Archive size={I} />, onSelect: () => s.archive([id]) },
    { label: 'Move to Trash', icon: <Trash2 size={I} />, danger: true, onSelect: () => s.trash([id]) },
  ];
}
