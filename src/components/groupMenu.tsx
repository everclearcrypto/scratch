import { ChevronsDownUp, ChevronsUpDown, FolderMinus, FolderPlus, Folder, Minus, Pencil, Plus, Trash2, XCircle, Check, SeparatorHorizontal } from 'lucide-react';
import { useStore } from '../state/store';
import { groupKey, groupOf, membersByGroup } from '../lib/arrange';
import type { MenuItem } from './ContextMenu';
import { useUi } from './uiStore';

const I = 15;

/** Ask for a name, then make a group holding these notes. */
export function newGroupFor(noteIds: string[]) {
  useUi.getState().askText({
    title: 'New group',
    label: 'Name (e.g. Projects)',
    confirmLabel: 'Create group',
    onSubmit: (name) => {
      const s = useStore.getState();
      const id = s.createGroup(name, noteIds);
      s.toggleCollapsed(id, false);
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
export function groupSubmenu(noteId: string): MenuItem {
  const s = useStore.getState();
  const current = s.notes[noteId]?.groupId ?? null;
  const groups = Object.values(s.groups).sort((a, b) => a.name.localeCompare(b.name));
  return {
    kind: 'sub',
    label: current && s.groups[current] ? `Group: ${s.groups[current].name}` : 'Add to group',
    icon: <Folder size={I} />,
    items: [
      { label: 'New group…', icon: <FolderPlus size={I} />, onSelect: () => newGroupFor([noteId]) },
      ...(groups.length ? [{ kind: 'sep' as const }] : []),
      ...groups.map((g) => ({
        label: g.name,
        icon: g.id === current ? <Check size={I} /> : <span className="menu-dot" style={{ background: g.color ? `var(--tab-${g.color})` : 'var(--faint)' }} />,
        onSelect: () => {
          if (g.id !== current) useStore.getState().moveToGroup([noteId], g.id);
        },
      })),
      ...(current ? [{ kind: 'sep' as const }, { label: 'Remove from group', icon: <FolderMinus size={I} />, onSelect: () => useStore.getState().moveToGroup([noteId], null) }] : []),
    ],
  };
}

/** Divider after this note (after its group, if it's in one). */
export function addDividerAfter(noteId: string | null) {
  const s = useStore.getState();
  s.addDivider(noteId);
}

/** Right-click on a group's title (sidebar or tab bar). */
export function groupMenu(id: string): MenuItem[] {
  const s = useStore.getState();
  const g = s.groups[id];
  if (!g) return [];
  const open = membersByGroup(s).get(id) ?? [];
  const folded = s.collapsed.includes(id);
  return [
    { label: 'Rename…', icon: <Pencil size={I} />, onSelect: () => renameGroupPrompt(id) },
    { kind: 'colors', value: g.color, onPick: (c) => useStore.getState().setGroupColor(id, c) },
    { label: 'New note in group', icon: <Plus size={I} />, onSelect: () => useStore.getState().newNoteInGroup(id) },
    {
      label: folded ? 'Expand' : 'Collapse',
      icon: folded ? <ChevronsUpDown size={I} /> : <ChevronsDownUp size={I} />,
      onSelect: () => useStore.getState().toggleCollapsed(id),
    },
    { label: 'Add divider below', icon: <SeparatorHorizontal size={I} />, onSelect: () => useStore.getState().addDivider(groupKey(id)) },
    { kind: 'sep' },
    {
      label: open.length === 1 ? 'Close its note' : `Close its ${open.length} notes`,
      icon: <XCircle size={I} />,
      disabled: !open.length,
      onSelect: () => useStore.getState().closeMany(open),
    },
    { label: open.length ? 'Ungroup' : 'Delete group', icon: <FolderMinus size={I} />, onSelect: () => useStore.getState().ungroup(id) },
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
