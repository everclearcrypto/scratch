import { useMemo, useRef } from 'react';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent, type Modifier } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Archive, CalendarDays, Check, ChevronsUpDown, Clock, Cloud, GitCompare, Inbox, Layers, Library, Pencil, Pin, Plus, Search, Tag, Trash2, HardDrive } from 'lucide-react';
import { createLibrary, renameLibrary, switchLibrary, useLibraries } from '../state/libraries';
import { useSync } from '../persist/sync';
import { deleteCollection, renameCollection, useCollections } from '../state/collections';
import { describeFilter, filterNotes } from '../lib/collections';
import { openDaily } from '../lib/daily';
import { useStore } from '../state/store';
import { displayTitle } from '../lib/notes';
import { useMenu } from './ContextMenu';
import { noteMenu } from './noteMenu';
import { NoteIcon } from './NoteIcon';
import { RenameInput } from './RenameInput';
import { NewNoteButton } from './TabBar';
import { NoteActions } from './NoteActions';
import { useSettings } from '../state/settings';
import { useUi, type BrowserView } from './uiStore';

const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 });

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

const NAV: { view: BrowserView; icon: typeof Inbox; label: string; hint: string }[] = [
  { view: 'inbox', icon: Inbox, label: 'Inbox', hint: 'Closed scratchpads you never saved' },
  { view: 'library', icon: Library, label: 'Library', hint: 'All your notes (not archived or in the Trash)' },
  { view: 'recent', icon: Clock, label: 'Recently closed', hint: 'Ctrl+Shift+T reopens the last one' },
  { view: 'tags', icon: Tag, label: 'Tags', hint: 'Browse and manage tags' },
  { view: 'archive', icon: Archive, label: 'Archive', hint: 'Out of the way, still searchable' },
  { view: 'trash', icon: Trash2, label: 'Trash', hint: 'Restore or delete forever' },
];

function useCounts(): Record<BrowserView, number> {
  const notes = useStore((s) => s.notes);
  const openIds = useStore((s) => s.openIds);
  const closed = useStore((s) => s.closedStack);
  return useMemo(() => {
    const c = { inbox: 0, library: 0, recent: 0, tags: 0, archive: 0, trash: 0, search: 0, conflicts: 0, collection: 0 };
    const open = new Set(openIds);
    const tags = new Set<string>();
    for (const n of Object.values(notes)) {
      if (n.status === 'scratch' && !open.has(n.id)) c.inbox++;
      // The Library lists every note that isn't archived or in the Trash.
      if ((n.status === 'library' || n.status === 'scratch') && !n.conflictOf) c.library++;
      else if (n.status === 'archived') c.archive++;
      else if (n.status === 'trashed') c.trash++;
      if (n.status !== 'trashed') n.tags.forEach((t) => tags.add(t.toLowerCase()));
      if (n.conflictOf && n.status !== 'trashed') c.conflicts++;
    }
    c.recent = closed.filter((id) => notes[id] && notes[id].status !== 'trashed').length;
    c.tags = tags.size;
    return c;
  }, [notes, openIds, closed]);
}

/** Saved Smart Collections, with live counts. Right-click to rename or delete. */
function CollectionRows() {
  const list = useCollections((c) => c.list);
  const notes = useStore((s) => s.notes);
  const view = useUi((s) => s.view);
  const viewTag = useUi((s) => s.viewTag);
  const showMenu = useMenu((s) => s.show);
  const counts = useMemo(() => {
    const all = Object.values(notes);
    return Object.fromEntries(list.map((c) => [c.id, filterNotes(all, c.filter).length]));
  }, [list, notes]);
  if (!list.length) return null;
  return (
    <>
      <div className="side-subhead">Collections</div>
      {list.map((c) => (
        <button
          key={c.id}
          className={`nav-row${view === 'collection' && viewTag === c.id ? ' active' : ''}`}
          title={describeFilter(c.filter)}
          onClick={() => useUi.getState().setView(view === 'collection' && viewTag === c.id ? null : 'collection', c.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            showMenu(e.clientX, e.clientY, [
              {
                label: 'Rename…',
                icon: <Pencil size={15} />,
                onSelect: () =>
                  useUi.getState().askText({ title: 'Rename collection', label: 'Name', initial: c.name, confirmLabel: 'Rename', onSubmit: (n) => void renameCollection(c.id, n) }),
              },
              { label: 'Delete collection', icon: <Trash2 size={15} />, danger: true, onSelect: () => void deleteCollection(c.id) },
            ]);
          }}
        >
          <Layers size={15} />
          <span>{c.name}</span>
          {counts[c.id] > 0 && <span className="nav-count">{counts[c.id]}</span>}
        </button>
      ))}
    </>
  );
}

/** Active library; click to switch, create or rename libraries. */
function LibraryChip() {
  const { active, libraries } = useLibraries();
  const syncOn = useSync((s) => s.state !== 'off');
  const showMenu = useMenu((s) => s.show);
  const current = libraries.find((l) => l.id === active);
  return (
    <button
      className="library-chip"
      title={syncOn ? 'Library (synced) — click to switch' : 'Library (this PC only) — click to switch'}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        showMenu(r.left, r.top - 8 - (libraries.length + 3) * 32, [
          ...libraries.map((l) => ({
            label: l.name,
            icon: l.id === active ? <Check size={15} /> : <span />,
            onSelect: () => void switchLibrary(l.id),
          })),
          { kind: 'sep' as const },
          {
            label: 'New library…',
            icon: <Plus size={15} />,
            onSelect: () =>
              useUi.getState().askText({
                title: 'New library',
                label: 'Name (e.g. Work)',
                confirmLabel: 'Create & switch',
                onSubmit: (name) => void createLibrary(name).then((lib) => switchLibrary(lib.id)),
              }),
          },
          {
            label: `Rename “${current?.name ?? ''}”…`,
            icon: <Pencil size={15} />,
            onSelect: () =>
              useUi.getState().askText({
                title: 'Rename library',
                label: 'Name',
                initial: current?.name,
                confirmLabel: 'Rename',
                onSubmit: (name) => void renameLibrary(active, name),
              }),
          },
        ]);
      }}
    >
      <span className="library-dot" />
      <span className="library-name">{current?.name ?? 'Personal'}</span>
      {syncOn ? <Cloud size={12} className="library-sync" /> : <HardDrive size={12} className="library-sync" />}
      <ChevronsUpDown size={12} className="library-sync" />
    </button>
  );
}

export function Sidebar() {
  const openIds = useStore((s) => s.openIds);
  const width = useStore((s) => s.sidebarWidth);
  const { reorder, setSidebarWidth, newNote } = useStore.getState();
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);
  const counts = useCounts();
  const showToday = useSettings((s) => s.showToday);
  const showInbox = useSettings((s) => s.showInbox);
  const showRecent = useSettings((s) => s.showRecent);
  const showCounts = useSettings((s) => s.showCounts);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const dragStart = useRef<{ x: number; w: number } | null>(null);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) reorder(String(active.id), String(over.id));
  };

  return (
    <aside className={`sidebar${showCounts ? "" : " no-counts"}`} style={{ width }}>
      <div className="side-section open-section">
        <div className="side-head">
          <span className="side-label">Open</span>
          <span className="side-count">{openIds.length}</span>
          <span className="grow" />
          <NewNoteButton compact />
        </div>
        <div
          className="side-list"
          title=""
          onDoubleClick={(e) => {
            // Double-click the empty space under the list for a new note.
            const t = e.target as HTMLElement;
            if (t === e.currentTarget || t.classList.contains('side-empty')) newNote();
          }}
        >
          <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[verticalOnly]} onDragEnd={onDragEnd}>
            <SortableContext items={openIds} strategy={verticalListSortingStrategy}>
              {openIds.map((id) => (
                <Row key={id} id={id} />
              ))}
            </SortableContext>
          </DndContext>
          {openIds.length === 0 && <div className="side-empty">No open notes · double-click for a new one</div>}
        </div>
      </div>

      <div className="side-section">
        <div className="side-head">
          <span className="side-label">Notes</span>
          <span className="grow" />
          <button className="icon-btn small" title="Search all notes (Ctrl+Shift+F)" onClick={() => setView(view === 'search' ? null : 'search')}>
            <Search size={14} />
          </button>
        </div>
        {showToday && (
          <button className="nav-row today" title="Today's scratchpad (Ctrl+Shift+D)" onClick={() => void openDaily()}>
            <CalendarDays size={15} />
            <span>Today</span>
          </button>
        )}
        {counts.conflicts > 0 && (
          <button
            className={`nav-row conflicts${view === 'conflicts' ? ' active' : ''}`}
            title="Notes edited on two PCs at once"
            onClick={() => setView(view === 'conflicts' ? null : 'conflicts')}
          >
            <GitCompare size={15} />
            <span>Conflicts</span>
            <span className="nav-count">{counts.conflicts}</span>
          </button>
        )}
        {NAV.filter(({ view: v }) => (v !== 'inbox' || showInbox) && (v !== 'recent' || showRecent)).map(({ view: v, icon: Icon, label, hint }) => (
          <button key={v} className={`nav-row${view === v ? ' active' : ''}`} title={hint} onClick={() => setView(view === v ? null : v)}>
            <Icon size={15} />
            <span>{label}</span>
            {counts[v] > 0 && <span className="nav-count">{counts[v]}</span>}
          </button>
        ))}
        <CollectionRows />
      </div>

      <div className="side-foot">
        <LibraryChip />
      </div>

      <div
        className="side-resizer"
        onPointerDown={(e) => {
          dragStart.current = { x: e.clientX, w: width };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragStart.current) return;
          const w = Math.round(Math.min(480, Math.max(180, dragStart.current.w + e.clientX - dragStart.current.x)));
          setSidebarWidth(w);
        }}
        onPointerUp={() => (dragStart.current = null)}
        onDoubleClick={() => setSidebarWidth(260)}
      />
    </aside>
  );
}
