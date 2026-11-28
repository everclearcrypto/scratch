import { useId, useMemo, useState } from 'react';
import { ChevronRight, Folder, FolderClosed, FolderOpen, Plus, X } from 'lucide-react';
import { isGroupKey, keyId } from '../lib/arrange';
import { displayTitle } from '../lib/notes';
import { useStore } from '../state/store';
import type { Note, NoteGroup } from '../types';
import { openNote, rowMenu } from './Browser';
import { useMenu } from './ContextMenu';
import { groupMenu, newGroupFor } from './groupMenu';
import { NoteIcon } from './NoteIcon';
import { useUi } from './uiStore';

function GroupRow({ group, notes, openIds, closed }: {
  group: NoteGroup;
  notes: Note[];
  openIds: Set<string>;
  closed: boolean;
}) {
  const [expanded, setExpanded] = useState(!closed);
  const panelId = useId();
  const showMenu = useMenu((s) => s.show);
  return (
    <section
      className={`side-group group-page-row${expanded ? '' : ' folded'}`}
      style={(group.color ? { '--gc': `var(--tab-${group.color})` } : {}) as React.CSSProperties}
      aria-label={group.name}
    >
      <div className="group-page-head" onContextMenu={(e) => {
        e.preventDefault();
        showMenu(e.clientX, e.clientY, groupMenu(group.id));
      }}>
        <button type="button" className="group-head" aria-controls={panelId}
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <ChevronRight size={15} className="group-chevron" />
          <span className="group-name">{group.name}</span>
          <span className="group-count">{notes.length}</span>
        </button>
        <button type="button" className="btn small group-toggle" onClick={() => {
          const state = useStore.getState();
          if (closed) state.reopenGroup(group.id);
          else state.closeGroup(group.id);
        }}>
          {closed ? <FolderOpen size={15} /> : <FolderClosed size={15} />}
          {closed ? 'Reopen group' : 'Close group'}
        </button>
      </div>
      <div id={panelId} hidden={!expanded} className="group-page-notes">
        {notes.length === 0 && <div className="group-page-empty">No notes in this group</div>}
        {notes.map((note) => (
          <button key={note.id} type="button" className="group-page-note"
            aria-disabled={note.status === 'trashed' || undefined}
            onClick={() => note.status !== 'trashed' && openNote(note.id)}
            onContextMenu={(e) => {
              e.preventDefault();
              showMenu(e.clientX, e.clientY, rowMenu(note));
            }}>
            <NoteIcon note={note} size={15} />
            <span className="group-note-title">{displayTitle(note)}</span>
            {openIds.has(note.id) && <span className="nr-badge">open</span>}
            {note.status === 'archived' && <span className="nr-badge">archived</span>}
            {note.status === 'trashed' && <span className="nr-badge">in trash</span>}
          </button>
        ))}
      </div>
    </section>
  );
}

export function GroupsPage() {
  const groups = useStore((s) => s.groups);
  const notes = useStore((s) => s.notes);
  const layout = useStore((s) => s.layout);
  const openIds = useStore((s) => s.openIds);
  const closed = useStore((s) => s.closedGroups);
  const rows = layout.filter(isGroupKey).map(keyId).filter((id) => groups[id]);
  const open = useMemo(() => new Set(openIds), [openIds]);
  const grouped = useMemo(() => {
    const byGroup = new Map<string, Note[]>();
    for (const note of Object.values(notes)) {
      if (!note.groupId) continue;
      const members = byGroup.get(note.groupId);
      if (members) members.push(note);
      else byGroup.set(note.groupId, [note]);
    }
    for (const members of byGroup.values()) members.sort((a, b) => displayTitle(a).localeCompare(displayTitle(b)));
    return byGroup;
  }, [notes]);

  return (
    <div className="browser">
      <div className="browser-head">
        <span className="browser-icon"><Folder size={18} /></span>
        <h1>Groups</h1>
        <span className="side-count">{rows.length}</span>
        <span className="grow" />
        <button className="btn small group-create" aria-label="New group" title="New group" onClick={() => newGroupFor([])}>
          <Plus size={15} /> <span>New group</span>
        </button>
        <button className="icon-btn" title="Back to notes (Esc)" onClick={() => useUi.getState().setView(null)}>
          <X size={16} />
        </button>
      </div>
      <div className="browser-list group-page-list">
        {rows.length === 0 && <div className="browser-empty">No groups yet.</div>}
        {rows.map((id) => <GroupRow key={id} group={groups[id]} notes={grouped.get(id) ?? []} openIds={open} closed={!!closed[id]} />)}
      </div>
    </div>
  );
}
