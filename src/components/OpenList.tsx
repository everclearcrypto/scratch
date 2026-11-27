import { useMemo, useState } from 'react';
import {
  DndContext,
  MeasuringStrategy,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type Modifier,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ChevronRight, Pin, Plus } from 'lucide-react';
import { useStore } from '../state/store';
import { displayTitle } from '../lib/notes';
import { groupKey, groupOf, isDividerKey, isGroupKey, keyId } from '../lib/arrange';
import { useMenu } from './ContextMenu';
import { noteMenu } from './noteMenu';
import { dividerLabelPrompt, dividerMenu, groupMenu, openListMenu, renameGroupPrompt } from './groupMenu';
import { NoteIcon } from './NoteIcon';
import { RenameInput } from './RenameInput';
import { NoteActions } from './NoteActions';
import { useUi } from './uiStore';

// The sidebar's Open list: pinned notes, then groups, dividers and loose
// notes in the order you arrange them (lib/arrange.ts). Everything is one
// sortable list, so notes can be dragged into, out of and between groups.

const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 });
const END = '__end';

export type Block = { kind: 'note'; id: string } | { kind: 'divider'; id: string } | { kind: 'group'; id: string; members: string[]; all: string[]; open: number };

/** Membership of open notes as a string, so the list doesn't re-render on every keystroke. */
const useShape = () =>
  useStore((s) => s.openIds.map((id) => `${id}:${s.notes[id]?.pinned ? 'p' : (groupOf(s.notes[id], s.groups) ?? '')}`).join('|'));

export function useOpenBlocks(hideGroup: string | null = null) {
  const shape = useShape();
  const layout = useStore((s) => s.layout);
  const groups = useStore((s) => s.groups);
  const dividers = useStore((s) => s.dividers);
  const collapsed = useStore((s) => s.collapsed);
  return useMemo(() => {
    const s = useStore.getState();
    const pinned = s.openIds.filter((id) => s.notes[id]?.pinned);
    const members = new Map<string, string[]>();
    for (const id of s.openIds) {
      const g = groupOf(s.notes[id], s.groups);
      if (g) members.set(g, [...(members.get(g) ?? []), id]);
    }
    const blocks: Block[] = [];
    for (const k of layout) {
      if (isGroupKey(k)) {
        const id = keyId(k);
        const m = members.get(id) ?? [];
        if (!m.length || !groups[id]) continue; // remembered, but nothing open
        blocks.push({ kind: 'group', id, members: collapsed.includes(id) || hideGroup === id ? [] : m, all: m, open: m.length });
      } else if (isDividerKey(k)) {
        if (dividers[keyId(k)]) blocks.push({ kind: 'divider', id: keyId(k) });
      } else if (s.notes[k]) blocks.push({ kind: 'note', id: k });
    }
    const flat = [
      ...pinned,
      ...blocks.flatMap((b) => (b.kind === 'group' ? [groupKey(b.id), ...b.members] : b.kind === 'divider' ? [`d:${b.id}`] : [b.id])),
    ];
    return { pinned, blocks, flat };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape, layout, groups, dividers, collapsed, hideGroup]);
}

function Row({ id }: { id: string }) {
  const note = useStore((s) => s.notes[id]);
  const active = useStore((s) => s.activeId === id);
  const renaming = useStore((s) => s.renaming?.id === id && s.renaming.where === 'sidebar');
  const { activate, close, setRenaming } = useStore.getState();
  const showMenu = useMenu((s) => s.show);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  if (!note) return null;
  const open = () => {
    activate(id);
    useUi.getState().setView(null);
  };
  const title = displayTitle(note);

  return (
    <div
      ref={setNodeRef}
      className={`row${active ? ' active' : ''}${isDragging ? ' dragging' : ''}${note.color ? ' colored' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition, ...(note.color ? { ['--tc']: `var(--tab-${note.color})` } : {}) } as React.CSSProperties}
      title={title}
      {...attributes}
      {...listeners}
      onMouseDown={(e) => e.button === 0 && open()}
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          close(id);
        }
      }}
      onDoubleClick={() => setRenaming({ id, where: 'sidebar' })}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        showMenu(e.clientX, e.clientY, noteMenu(id, 'sidebar'));
      }}
    >
      <NoteIcon note={note} />
      {renaming ? (
        <RenameInput id={id} className="row-rename" />
      ) : (
        <span className={`row-title${note.title === null && !note.plain.trim() ? ' untitled' : ''}`}>{title}</span>
      )}
      {note.pinned && <Pin size={11} className="row-pin" />}
      <NoteActions id={id} title={title} pinned={false} kind="row" />
    </div>
  );
}

function GroupBlock({ id, members, open, target, moving }: { id: string; members: string[]; open: number; target: boolean; moving: boolean }) {
  const group = useStore((s) => s.groups[id]);
  const folded = useStore((s) => s.collapsed.includes(id));
  const showMenu = useMenu((s) => s.show);
  // Only the title is sortable: dragging it moves the group (its notes are
  // hidden meanwhile). The outline around it is plain layout.
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: groupKey(id) });
  if (!group) return null;
  return (
    <div
      className={`side-group${group.color ? ' colored' : ''}${folded ? ' folded' : ''}${isDragging || moving ? ' moving' : ''}${target ? ' drop-target' : ''}`}
      style={(group.color ? { ['--gc']: `var(--tab-${group.color})` } : {}) as React.CSSProperties}
      role="group"
      aria-label={group.name}
    >
      <div
        ref={setNodeRef}
        className={`group-head${isDragging ? ' dragging' : ''}`}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        title={`${group.name} · click to ${folded ? 'expand' : 'collapse'}, drag to move, right-click for options`}
        {...attributes}
        {...listeners}
        aria-expanded={!folded}
        onClick={() => useStore.getState().toggleCollapsed(id)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          renameGroupPrompt(id);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          showMenu(e.clientX, e.clientY, groupMenu(id));
        }}
      >
        <ChevronRight size={12} strokeWidth={2.5} className="group-chevron" />
        <span className="group-name">{group.name}</span>
        <span className="group-count">{open}</span>
        <span className="grow" />
        <button
          className="group-add"
          title={`New note in ${group.name}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            useStore.getState().newNoteInGroup(id);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Plus size={13} strokeWidth={2.25} />
        </button>
      </div>
      {members.length > 0 && (
        <div className="group-body">
          {members.map((m) => (
            <Row key={m} id={m} />
          ))}
        </div>
      )}
    </div>
  );
}

function DividerRow({ id }: { id: string }) {
  const label = useStore((s) => s.dividers[id]?.label ?? '');
  const showMenu = useMenu((s) => s.show);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: `d:${id}` });
  return (
    <div
      ref={setNodeRef}
      className={`side-divider${label ? ' labelled' : ''}${isDragging ? ' dragging' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      title={label ? `${label} · double-click to edit, right-click for options` : 'Divider · double-click to add a label, right-click for options'}
      {...attributes}
      {...listeners}
      onDoubleClick={(e) => {
        e.stopPropagation();
        dividerLabelPrompt(id);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        showMenu(e.clientX, e.clientY, dividerMenu(id));
      }}
    >
      {label && <span className="divider-label">{label}</span>}
      <span className="divider-line" />
    </div>
  );
}

/** Drop here to put a note at the very end, outside any group. */
function EndZone() {
  const { setNodeRef } = useSortable({ id: END, disabled: { draggable: true } });
  return <div ref={setNodeRef} className="side-end" aria-hidden />;
}

export function OpenList() {
  const openCount = useStore((s) => s.openIds.length);
  const newNote = useStore((s) => s.newNote);
  const showMenu = useMenu((s) => s.show);
  const [dragGroup, setDragGroup] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const { pinned, blocks, flat } = useOpenBlocks(dragGroup);
  const items = useMemo(() => [...flat, END], [flat]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  // Which group a drop here would join (outlined while dragging).
  const targetOf = (active: string, over: string | null): string | null => {
    if (!over || isGroupKey(active) || isDividerKey(active)) return null;
    const s = useStore.getState();
    if (s.notes[active]?.pinned) return null;
    if (isGroupKey(over)) {
      const id = keyId(over);
      return items.indexOf(active) < items.indexOf(over) && !s.collapsed.includes(id) ? id : null;
    }
    return groupOf(s.notes[over], s.groups);
  };

  const onDragStart = ({ active }: DragStartEvent) => {
    const id = String(active.id);
    if (isGroupKey(id)) setDragGroup(keyId(id));
  };
  const onDragOver = ({ active, over }: DragOverEvent) => {
    const t = targetOf(String(active.id), over ? String(over.id) : null);
    setTarget((x) => (x === t ? x : t));
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const a = String(active.id);
    setDragGroup(null);
    setTarget(null);
    if (over && a !== over.id) useStore.getState().drop(items, a, String(over.id));
  };

  return (
    <div
      className="side-list"
      title=""
      onDoubleClick={(e) => {
        // Double-click the empty space under the list for a new note.
        const t = e.target as HTMLElement;
        if (t === e.currentTarget || t.classList.contains('side-empty') || t.classList.contains('side-end')) newNote();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        showMenu(e.clientX, e.clientY, openListMenu());
      }}
    >
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={[verticalOnly]}
        measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setDragGroup(null);
          setTarget(null);
        }}
      >
        <SortableContext items={items} strategy={verticalListSortingStrategy}>
          {pinned.map((id) => (
            <Row key={id} id={id} />
          ))}
          {blocks.map((b) =>
            b.kind === 'note' ? (
              <Row key={b.id} id={b.id} />
            ) : b.kind === 'divider' ? (
              <DividerRow key={`d:${b.id}`} id={b.id} />
            ) : (
              <GroupBlock key={`g:${b.id}`} id={b.id} members={b.members} open={b.open} target={target === b.id} moving={dragGroup === b.id} />
            ),
          )}
          {openCount > 0 && <EndZone />}
        </SortableContext>
      </DndContext>
      {openCount === 0 && <div className="side-empty">No open notes · double-click for a new one</div>}
    </div>
  );
}
