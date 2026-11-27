import { useCallback, useEffect, useRef, useState } from 'react';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent, type Modifier } from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { LayoutTemplate, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ClipboardPaste, FileType2, Plus, StickyNote } from 'lucide-react';
import { newNoteFromClipboard, openDaily } from '../lib/daily';
import { newFromTemplate, useTemplates } from '../state/templates';
import { useStore } from '../state/store';
import { displayTitle } from '../lib/notes';
import { useMenu } from './ContextMenu';
import { noteMenu } from './noteMenu';
import { NoteIcon } from './NoteIcon';
import { NoteActions } from './NoteActions';
import { useSettings } from '../state/settings';
import { RenameInput } from './RenameInput';
import { useUi } from './uiStore';

const horizontalOnly: Modifier = ({ transform }) => ({ ...transform, y: 0 });

function Tab({ id }: { id: string }) {
  const note = useStore((s) => s.notes[id]);
  const active = useStore((s) => s.activeId === id);
  const renaming = useStore((s) => s.renaming?.id === id && s.renaming.where === 'tab');
  const { activate, close, setRenaming } = useStore.getState();
  const showMenu = useMenu((s) => s.show);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [active]);

  if (!note) return null;
  const title = displayTitle(note);
  const style: React.CSSProperties & Record<string, string | undefined> = {
    transform: CSS.Translate.toString(transform),
    transition,
  };
  if (note.color) style['--tc'] = `var(--tab-${note.color})`;

  return (
    <div
      ref={(el) => {
        setNodeRef(el);
        ref.current = el;
      }}
      className={`tab${active ? ' active' : ''}${isDragging ? ' dragging' : ''}${note.pinned ? ' pinned' : ''}${note.color ? ' colored' : ''}`}
      style={style}
      title={title}
      {...attributes}
      {...listeners}
      role="tab"
      aria-selected={active}
      onMouseDown={(e) => {
        if (e.button === 0) {
          activate(id);
          useUi.getState().setView(null);
        }
      }}
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          close(id);
        }
      }}
      onDoubleClick={() => setRenaming({ id, where: 'tab' })}
      onContextMenu={(e) => {
        e.preventDefault();
        showMenu(e.clientX, e.clientY, noteMenu(id, 'tab'));
      }}
    >
      <NoteIcon note={note} size={13} />
      {renaming ? (
        <RenameInput id={id} className="tab-rename" />
      ) : (
        <span className={`tab-title${note.title === null && !note.plain.trim() ? ' untitled' : ''}`}>{title}</span>
      )}
      <NoteActions id={id} title={title} pinned={note.pinned} kind="tab" />
    </div>
  );
}

export function NewNoteButton({ compact }: { compact?: boolean }) {
  const newNote = useStore((s) => s.newNote);
  const showMenu = useMenu((s) => s.show);
  return (
    <div className={`split-btn${compact ? ' compact' : ''}`} onDoubleClick={(e) => e.stopPropagation()}>
      <button className="split-main" title="New note (Ctrl+N)" onClick={() => newNote()}>
        <Plus size={15} strokeWidth={2.25} />
      </button>
      <button
        className="split-more"
        title="New note options"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          showMenu(r.left - 190, r.bottom + 6, [
            { label: 'Rich text note', icon: <StickyNote size={15} />, shortcut: 'Ctrl+N', onSelect: () => newNote('rich') },
            { label: 'Plain text note', icon: <FileType2 size={15} />, shortcut: 'Ctrl+Shift+N', onSelect: () => newNote('plain') },
            { kind: 'sep' },
            { label: 'Note from clipboard', icon: <ClipboardPaste size={15} />, onSelect: () => void newNoteFromClipboard() },
            ...(useSettings.getState().showToday
              ? [{ label: "Today's scratchpad", icon: <CalendarDays size={15} />, shortcut: 'Ctrl+Shift+D', onSelect: () => void openDaily() }]
              : []),
            ...(useTemplates.getState().list.length ? [{ kind: 'sep' as const }] : []),
            ...useTemplates.getState().list.map((t) => ({ label: t.name, icon: <LayoutTemplate size={15} />, onSelect: () => newFromTemplate(t.id) })),
          ]);
        }}
      >
        <ChevronDown size={12} strokeWidth={2.25} />
      </button>
    </div>
  );
}

export function TabBar() {
  const openIds = useStore((s) => s.openIds);
  const reorder = useStore((s) => s.reorder);
  const newNote = useStore((s) => s.newNote);
  const scroller = useRef<HTMLDivElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  // Arrows appear when the tabs don't fit, like Notepad++.
  const [edges, setEdges] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setEdges((e) => (e.left === left && e.right === right ? e : { left, right }));
  }, []);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    for (const child of Array.from(el.children)) ro.observe(child);
    measure();
    return () => ro.disconnect();
  }, [measure, openIds]);
  const step = (dir: -1 | 1) => {
    const el = scroller.current;
    if (el) el.scrollBy({ left: dir * Math.max(160, el.clientWidth * 0.7), behavior: 'smooth' });
  };
  const overflow = edges.left || edges.right;

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) reorder(String(active.id), String(over.id));
  };

  return (
    // Double-clicking empty space beside the tabs makes a new note, as in Notepad++.
    <div
      className="tabbar"
      role="tablist"
      onDoubleClick={(e) => {
        const t = e.target as HTMLElement;
        if (t === e.currentTarget || t === scroller.current) newNote();
      }}
    >
      {overflow && (
        <button className="tab-nav" title="Scroll tabs left" disabled={!edges.left} onClick={() => step(-1)} onDoubleClick={(e) => e.stopPropagation()}>
          <ChevronLeft size={15} strokeWidth={2.25} />
        </button>
      )}
      <div
        className={`tabs-scroll${edges.left ? ' fade-left' : ''}${edges.right ? ' fade-right' : ''}`}
        ref={scroller}
        onScroll={measure}
        onWheel={(e) => {
          if (scroller.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) scroller.current.scrollLeft += e.deltaY;
        }}
      >
        <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[horizontalOnly]} onDragEnd={onDragEnd}>
          <SortableContext items={openIds} strategy={horizontalListSortingStrategy}>
            {openIds.map((id) => (
              <Tab key={id} id={id} />
            ))}
          </SortableContext>
        </DndContext>
      </div>
      {overflow && (
        <button className="tab-nav" title="Scroll tabs right" disabled={!edges.right} onClick={() => step(1)} onDoubleClick={(e) => e.stopPropagation()}>
          <ChevronRight size={15} strokeWidth={2.25} />
        </button>
      )}
      <NewNoteButton />
    </div>
  );
}
