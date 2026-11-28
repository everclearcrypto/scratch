import { ChevronsDownUp, ChevronsUpDown, FolderMinus, FolderPlus, Folder, FolderOpen, FolderClosed, List, Minus, Pencil, Plus, Trash2, Check, SeparatorHorizontal } from 'lucide-react';
import { useStore } from '../state/store';
import { canReopenGroupNote, groupKey, groupOf, notesInGroup } from '../lib/arrange';
import type { MenuItem } from './ContextMenu';
import { useUi } from './uiStore';

const I = 15;

/** Ask for a name, then make a group holding these notes. */
export function newGroupFor(noteIds: string[], onAssigned?: (name: string | null) => void) {
  useUi.getState().askText({
    title: 'New group',
    label: 'Name (e.g. Projects)',
    confirmLabel: 'Create group',
    onSubmit: (name) => {
      const s = useStore.getState();
      const id = s.createGroup(name, noteIds);
      s.toggleCollapsed(id, false);
      onAssigned?.(name);
    },
  });
}

export function renameGroupPrompt(id: string) {
  const g = useStore.getState().groups[id];
  if (!g) return;
  useUi.getState().askText({
    title: 'Rename group',
    label: 'Name',
    initial: g.name,
    confirmLabel: 'Rename',
    onSubmit: (name) => useStore.getState().renameGroup(id, name),
  });
}

export function dividerLabelPrompt(id: string) {
  const d = useStore.getState().dividers[id];
  if (!d) return;
  useUi.getState().askText({
    title: d.label ? 'Divider label' : 'Label this divider',
    label: 'Label (leave empty for a plain line)',
    initial: d.label,
    confirmLabel: 'Save',
    allowEmpty: true,
    onSubmit: (label) => useStore.getState().setDividerLabel(id, label),
  });
}

/** "Group ▸" submenu for a note's right-click menu. */
export function groupChoices(noteIds: string[], onAssigned?: (name: string | null) => void): MenuItem[] {
  const s = useStore.getState();
  const current = s.notes[noteIds[0]]?.groupId;
  const groups = Object.values(s.groups).sort((a, b) => a.name.localeCompare(b.name));
  const move = (id: string | null) => {
    const state = useStore.getState();
    if (id && !state.groups[id]) return;
    state.moveToGroup(noteIds, id);
    onAssigned?.(id ? state.groups[id].name : null);
  };
  return [
    { label: 'New group…', icon: <FolderPlus size={I} />, onSelect: () => newGroupFor(noteIds, onAssigned) },
    ...(groups.length ? [{ kind: 'sep' as const }] : []),
    ...groups.map((g) => {
      const selected = g.id === current && noteIds.every((id) => s.notes[id]?.groupId === g.id);
      return {
        label: g.name,
        icon: selected ? <Check size={I} /> : <span className="menu-dot" style={{ background: g.color ? `var(--tab-${g.color})` : 'var(--faint)' }} />,
        disabled: selected,
        onSelect: () => move(g.id),
      };
    }),
    ...(noteIds.some((id) => s.notes[id]?.groupId) ? [
      { kind: 'sep' as const },
      { label: 'Remove from group', icon: <FolderMinus size={I} />, onSelect: () => move(null) },
    ] : []),
  ];
}

export function groupSubmenu(noteId: string): MenuItem {
  const s = useStore.getState();
  const current = s.notes[noteId]?.groupId;
  return {
    kind: 'sub',
    label: current && s.groups[current] ? `Group: ${s.groups[current].name}` : 'Add to group',
    icon: <Folder size={I} />,
    items: groupChoices([noteId]),
  };
}

/** Divider after this note (after its group, if it's in one). */
export function addDividerAfter(noteId: string | null) {
  const s = useStore.getState();
  s.addDivider(noteId);
}

export function newGroupNote(id: string) {
  useStore.getState().newNoteInGroup(id);
  useUi.getState().setView(null);
}

/** Right-click on a group's title (sidebar or tab bar). */
export function groupMenu(id: string): MenuItem[] {
  const s = useStore.getState();
  const g = s.groups[id];
  if (!g) return [];
  const closed = !!s.closedGroups[id];
  const members = notesInGroup(s.notes, id);
  const canReopen = members.some((n) => canReopenGroupNote(n) && !s.openIds.includes(n.id));
  const folded = s.collapsed.includes(id);
  const workspaceActions: MenuItem[] = closed ? [] : [
    {
      label: 'Reopen all',
      icon: <FolderOpen size={I} />,
      disabled: !canReopen,
      onSelect: () => {
        if (useStore.getState().reopenGroup(id)) useUi.getState().setView(null);
      },
    },
    {
      label: folded ? 'Expand' : 'Collapse',
      icon: folded ? <ChevronsUpDown size={I} /> : <ChevronsDownUp size={I} />,
      onSelect: () => useStore.getState().toggleCollapsed(id),
    },
    { label: 'Add divider below', icon: <SeparatorHorizontal size={I} />, onSelect: () => useStore.getState().addDivider(groupKey(id)) },
  ];
  return [
    { label: 'Rename…', icon: <Pencil size={I} />, onSelect: () => renameGroupPrompt(id) },
    { kind: 'colors', value: g.color, onPick: (c) => useStore.getState().setGroupColor(id, c) },
    { label: 'New note in group', icon: <Plus size={I} />, onSelect: () => newGroupNote(id) },
    { label: 'View all notes', icon: <List size={I} />, onSelect: () => useUi.getState().setView('group', id) },
    ...workspaceActions,
    { kind: 'sep' },
    {
      label: closed ? 'Reopen group' : 'Close group',
      icon: closed ? <FolderOpen size={I} /> : <FolderClosed size={I} />,
      onSelect: () => closed ? useStore.getState().reopenGroup(id) : useStore.getState().closeGroup(id),
    },
    { label: members.length ? 'Ungroup' : 'Delete group', icon: <FolderMinus size={I} />, onSelect: () => useStore.getState().ungroup(id) },
  ];
}

export function dividerMenu(id: string): MenuItem[] {
  const d = useStore.getState().dividers[id];
  if (!d) return [];
  return [
    { label: d.label ? 'Edit label…' : 'Add a label…', icon: <Pencil size={I} />, onSelect: () => dividerLabelPrompt(id) },
    ...(d.label ? [{ label: 'Remove label', icon: <Minus size={I} />, onSelect: () => useStore.getState().setDividerLabel(id, '') }] : []),
    { kind: 'sep' },
    { label: 'Remove divider', icon: <Trash2 size={I} />, danger: true, onSelect: () => useStore.getState().removeDivider(id) },
  ];
}

/** Right-click on empty space in the Open list. */
export function openListMenu(): MenuItem[] {
  const s = useStore.getState();
  return [
    { label: 'New note', icon: <Plus size={I} />, shortcut: 'Ctrl+N', onSelect: () => s.newNote() },
    { label: 'New group…', icon: <FolderPlus size={I} />, onSelect: () => newGroupFor([]) },
    { label: 'Add divider', icon: <SeparatorHorizontal size={I} />, onSelect: () => s.addDivider(null) },
  ];
}

export { groupOf };
