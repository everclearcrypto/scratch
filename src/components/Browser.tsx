import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Archive, ArchiveRestore, BookMarked, Clock, Folder, FolderOpen, GitCompare, History, Layers, Inbox, Library, Link, Link2, Pencil, Search, Tag, Trash2, Undo2, X, Tags as TagsIcon, ImageIcon,
} from 'lucide-react';
import { useStore } from '../state/store';
import { displayTitle, haystack } from '../lib/notes';
import { canReopenGroupNote, notesInGroup } from '../lib/arrange';
import { EMPTY_FILTER, NOTE_LIST_STATUSES, describeFilter, filterNotes, isFilterActive } from '../lib/collections';
import { saveCollection, updateCollection, useCollections } from '../state/collections';
import { isTauri } from '../lib/platform';
import { backend, type SearchHit } from '../persist/backend';
import { flushAll } from '../persist/autosave';
import { backlinkSources, copyNoteLink } from '../lib/noteLinks';
import type { Note, TabColor } from '../types';
import { NoteIcon } from './NoteIcon';
import { TagChip, useAllTags } from './TagInput';
import { useMenu, type MenuItem } from './ContextMenu';
import { groupChoices } from './groupMenu';
import { useUi, type BrowserOptions, type BrowserView } from './uiStore';

const META: Record<Exclude<BrowserView, 'groups'>, { title: string; icon: ReactNode; empty: string }> = {
  inbox: { title: 'Inbox', icon: <Inbox size={18} />, empty: 'Scratchpads you close without saving land here, so nothing is ever lost.' },
  library: { title: 'Library', icon: <Library size={18} />, empty: 'No notes match.' },
  recent: { title: 'Recently closed', icon: <Clock size={18} />, empty: 'Notes you close show up here. Ctrl+Shift+T reopens the last one.' },
  tags: { title: 'Tags', icon: <TagsIcon size={18} />, empty: 'No tags yet. Add them with the tag button in a note’s toolbar.' },
  archive: { title: 'Archive', icon: <Archive size={18} />, empty: 'Archived notes are out of the way but still searchable and restorable.' },
  trash: { title: 'Trash', icon: <Trash2 size={18} />, empty: 'Trash is empty.' },
  search: { title: 'Search', icon: <Search size={18} />, empty: 'Search note titles, text, tags, and attachment names.' },
  collection: { title: 'Collection', icon: <Layers size={18} />, empty: 'No notes match this collection right now.' },
  group: { title: 'Group', icon: <Folder size={18} />, empty: 'This group has no notes.' },
  conflicts: {
    title: 'Conflicts',
    icon: <GitCompare size={18} />,
    empty: 'No conflicts. When a note is edited on two PCs before they sync, the other version shows up here.',
  },
};

type Sort = BrowserOptions['sort'];

/** Rows rendered at a time in long lists. */
const PAGE = 120;

const rel = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const short = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
export function ago(ts: number): string {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return rel.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return rel.format(-Math.round(s / 3600), 'hour');
  if (s < 7 * 86400) return rel.format(-Math.round(s / 86400), 'day');
  return short.format(new Date(ts));
}

/** Render an FTS snippet, highlighting the \u0001…\u0002 marked matches. */
function Snippet({ text }: { text: string }) {
  const parts = text.split(/(\u0001[^\u0002]*\u0002)/g);
  return (
    <>
      {parts.map((p, i) => (p.startsWith('\u0001') ? <mark key={i}>{p.slice(1, -1)}</mark> : <span key={i}>{p}</span>))}
    </>
  );
}

function excerpt(n: Note, q: string): string {
  const text = n.plain.replace(/\s+/g, ' ').trim();
  if (q) {
    const i = text.toLowerCase().indexOf(q.toLowerCase());
    if (i > 40) return `…${text.slice(i - 30, i + 140)}`;
  }
  const title = displayTitle(n);
  return (text.startsWith(title) ? text.slice(title.length) : text).trim().slice(0, 160);
}

export function openNote(id: string, reveal?: string) {
  const s = useStore.getState();
  s.activate(id);
  if (reveal) s.setReveal({ id, term: reveal });
  useUi.getState().setView(null);
}

export function rowMenu(n: Note): MenuItem[] {
  const s = useStore.getState();
  const ui = useUi.getState();
  const items: MenuItem[] = [];
  if (n.status !== 'trashed') {
    items.push({ label: 'Open', icon: <BookMarked size={15} />, onSelect: () => openNote(n.id) });
    items.push({ label: 'Copy note link', icon: <Link size={15} />, onSelect: () => void copyNoteLink(n.id) });
    items.push({ label: 'Linked from…', icon: <Link2 size={15} />, onSelect: () => ui.setBacklinks(n.id) });
    items.push({ label: n.status === 'library' ? 'Edit title & tags…' : 'Save to Library…', icon: <Tag size={15} />, onSelect: () => ui.setSaveDialog(n.id) });
    items.push({ label: 'Version history…', icon: <History size={15} />, onSelect: () => ui.setHistory(n.id) });
    items.push({ kind: 'sep' });
    if (n.status === 'archived') items.push({ label: 'Restore to Library', icon: <ArchiveRestore size={15} />, onSelect: () => s.restore([n.id]) });
    else items.push({ label: 'Archive', icon: <Archive size={15} />, onSelect: () => s.archive([n.id]) });
    items.push({ label: 'Move to Trash', icon: <Trash2 size={15} />, danger: true, onSelect: () => s.trash([n.id]) });
  } else {
    items.push({ label: 'Linked from…', icon: <Link2 size={15} />, onSelect: () => ui.setBacklinks(n.id) });
    items.push({ label: 'Restore', icon: <Undo2 size={15} />, onSelect: () => s.restore([n.id]) });
  }
  return items;
}

function TagsView() {
  const all = useAllTags();
  const notes = useStore((s) => s.notes);
  const colors = useStore((s) => s.tagColors);
  const showMenu = useMenu((s) => s.show);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const n of Object.values(notes)) if (n.status !== 'trashed') n.tags.forEach((t) => c.set(t, (c.get(t) ?? 0) + 1));
    return c;
  }, [notes]);
  const s = useStore.getState();

  const rename = async (from: string, to: string) => {
    setRenaming(null);
    if (!to.trim() || to.trim() === from) return;
    if (isTauri) await backend.renameTag(from, to.trim());
    s.renameTagLocal(from, to.trim());
  };
  const remove = async (name: string) => {
    setConfirmDelete(null);
    if (isTauri) await backend.deleteTag(name);
    s.deleteTagLocal(name);
    s.showToast(`Deleted tag “${name}”. The notes are untouched.`);
  };
  const recolor = (name: string, color: TabColor | null) => {
    if (isTauri) void backend.setTagColor(name, color);
    s.setTagColors({ ...useStore.getState().tagColors, [name]: color });
  };

  if (!all.length) return <div className="browser-empty">{META.tags.empty}</div>;
  return (
    <div className="tag-list">
      {[...all].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })).map((t) => (
        <div key={t} className="tag-row" onClick={() => renaming !== t && useUi.getState().setView('library', t)}>
          <button
            className="tag-color"
            title="Colour"
            style={colors[t] ? ({ '--tc': `var(--tab-${colors[t]})` } as React.CSSProperties) : undefined}
            onClick={(e) => {
              e.stopPropagation();
              showMenu(e.clientX, e.clientY, [{ kind: 'colors', value: colors[t] ?? null, onPick: (c) => recolor(t, c) }]);
            }}
          />
          {renaming === t ? (
            <input
              className="rename-input"
              autoFocus
              defaultValue={t}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void rename(t, e.currentTarget.value);
                if (e.key === 'Escape') setRenaming(null);
              }}
              onBlur={(e) => void rename(t, e.currentTarget.value)}
            />
          ) : (
            <span className="tag-name" style={{ paddingLeft: `${(t.split('/').length - 1) * 20}px` }}>
              {t.includes('/') ? (
                <>
                  <span className="tag-parent">{t.slice(0, t.lastIndexOf('/') + 1)}</span>
                  {t.slice(t.lastIndexOf('/') + 1)}
                </>
              ) : (
                t
              )}
            </span>
          )}
          <span className="tag-count">{counts.get(t) ?? 0}</span>
          <button className="icon-btn" title="Rename (renaming onto an existing tag merges them)" onClick={(e) => { e.stopPropagation(); setRenaming(t); }}>
            <Pencil size={14} />
          </button>
          {confirmDelete === t ? (
            <button className="btn danger small" onClick={(e) => { e.stopPropagation(); void remove(t); }}>
              Delete tag
            </button>
          ) : (
            <button className="icon-btn" title="Delete tag (keeps the notes)" onClick={(e) => { e.stopPropagation(); setConfirmDelete(t); }}>
              <Trash2 size={14} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function Browser({ view }: { view: keyof typeof META }) {
  const viewKey = useUi((s) => s.viewKey);
  const notes = useStore((s) => s.notes);
  const group = useStore((s) => view === 'group' && viewKey ? s.groups[viewKey] : undefined);
  const groupClosed = useStore((s) => !!(group && s.closedGroups[group.id]));
  const openIds = useStore((s) => s.openIds);
  const closedStack = useStore((s) => s.closedStack);
  const showMenu = useMenu((s) => s.show);
  const allTags = useAllTags();
  const { filter: currentFilter, sort, withArchived, withTrash } = useUi((s) => s.browserOptions);
  const { setBrowserFilter, setBrowserOptions } = useUi.getState();
  const { text: q, tags: tagFilter, tagMode, kind, imagesOnly, untagged, days, scope, statuses } = currentFilter;
  const collections = useCollections((c) => c.list);
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<'delete' | 'empty' | null>(null);
  const [deleteLinks, setDeleteLinks] = useState<{ key: string; count: number | null } | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const searchBox = useRef<HTMLInputElement>(null);
  const meta = META[view];

  useEffect(() => {
    setSelected(new Set());
    setConfirm(null);
    setHits(null);
    const frame = requestAnimationFrame(() => searchBox.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [view, viewKey]);

  // Full-text search (debounced).
  useEffect(() => {
    if (view !== 'search') return;
    const term = q.trim();
    if (!term) return setHits(null);
    let current = true;
    const t = window.setTimeout(async () => {
      if (isTauri) {
        try {
          await flushAll();
          const results = await backend.searchNotes(term, withArchived, withTrash);
          if (current) setHits(results);
        } catch (e) {
          if (current) useStore.getState().showToast(`Search failed: ${String(e)}`, 'error');
        }
      } else
        setHits(
          Object.values(useStore.getState().notes)
            .filter((n) => `${displayTitle(n)} ${n.plain} ${n.tags.join(' ')}`.toLowerCase().includes(term.toLowerCase()))
            .map((n) => ({ id: n.id, snippet: excerpt(n, term) })),
        );
    }, 120);
    return () => { current = false; window.clearTimeout(t); };
  }, [q, view, withArchived, withTrash]);

  // Back to the first chunk whenever what's listed changes.
  useEffect(() => setLimit(PAGE), [view, viewKey, currentFilter, sort, hits]);

  const collection = view === 'collection' ? collections.find((c) => c.id === viewKey) : undefined;
  const collectionChanged = !!collection && JSON.stringify(collection.filter) !== JSON.stringify(currentFilter);
  const groupNotes = useMemo(() => group ? notesInGroup(notes, group.id) : [], [group, notes]);
  const canReopen = groupClosed || groupNotes.some((n) => canReopenGroupNote(n) && !openIds.includes(n.id));

  const rows: { n: Note; snippet?: string; attachmentMatch?: boolean }[] = useMemo(() => {
    if (view === 'search') return (hits ?? []).filter((h) => notes[h.id]).map((h) => ({
      n: notes[h.id], snippet: h.snippet, attachmentMatch: h.attachmentMatch,
    }));
    let list: Note[];
    const filtered = view === 'library' || view === 'collection';
    switch (view) {
      case 'inbox':
        list = Object.values(notes).filter((n) => n.status === 'scratch' && !openIds.includes(n.id));
        break;
      case 'library':
      case 'collection':
        list = filterNotes(Object.values(notes), currentFilter, new Set(openIds));
        break;
      case 'group':
        list = groupNotes;
        break;
      case 'recent':
        list = [...closedStack].reverse().map((id) => notes[id]).filter((n) => n && n.status !== 'trashed');
        break;
      case 'archive':
        list = Object.values(notes).filter((n) => n.status === 'archived');
        break;
      case 'trash':
        list = Object.values(notes).filter((n) => n.status === 'trashed');
        break;
      case 'conflicts':
        list = Object.values(notes).filter((n) => n.conflictOf && n.status !== 'trashed');
        break;
      default:
        list = [];
    }
    const needle = q.trim().toLowerCase();
    if (needle && !filtered) list = list.filter((n) => haystack(n).includes(needle));
    if (view !== 'recent') {
      const by: Record<Sort, (a: Note, b: Note) => number> = {
        updated: (a, b) => b.updatedAt - a.updatedAt,
        created: (a, b) => b.createdAt - a.createdAt,
        opened: (a, b) => b.openedAt - a.openedAt,
        title: (a, b) => displayTitle(a).localeCompare(displayTitle(b)),
      };
      list = [...list].sort(view === 'trash' ? (a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0) : by[sort]);
    }
    return list.map((n) => ({ n }));
  }, [view, hits, notes, openIds, closedStack, q, sort, currentFilter, groupNotes]);

  const s = useStore.getState();
  const canSelect = view !== 'group';
  const sel = canSelect && selected.size ? rows.filter(({ n }) => selected.has(n.id)).map(({ n }) => n.id) : [];
  const archivedSelection = sel.filter((id) => notes[id].status === 'archived');
  const activeSelection = sel.filter((id) => canReopenGroupNote(notes[id]));
  // "Select all" means every note the current filter shows, not just the rendered chunk.
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.n.id));
  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const deleteForever = (ids: string[]) => {
    s.deleteForever(ids);
    setSelected(new Set());
    setConfirm(null);
    s.showToast(ids.length === 1 ? 'Deleted forever' : `Deleted ${ids.length} notes forever`);
  };
  const trashIds = Object.values(notes).filter((n) => n.status === 'trashed').map((n) => n.id);
  const deleteKey = confirm ? JSON.stringify(confirm === 'empty' ? trashIds : sel) : null;
  useEffect(() => {
    if (!deleteKey) return;
    let current = true;
    void backlinkSources(JSON.parse(deleteKey)).then(
      (ids) => { if (current) setDeleteLinks({ key: deleteKey, count: ids.length }); },
      () => { if (current) setDeleteLinks({ key: deleteKey, count: null }); },
    );
    return () => { current = false; };
  }, [deleteKey]);

  const checkedLinks = deleteKey && deleteLinks?.key === deleteKey ? deleteLinks : null;
  const linkWarning = !checkedLinks ? 'Checking note links…' : checkedLinks.count === null
    ? 'Could not check note links.'
    : checkedLinks.count ? `${checkedLinks.count} ${checkedLinks.count === 1 ? 'note links' : 'notes link'} to this selection.` : null;

  return (
    <div className="browser" onKeyDown={(e) => e.key === 'Escape' && useUi.getState().setView(null)}>
      <div className="browser-head">
        <span className="browser-icon">{meta.icon}</span>
        <h1>{group?.name ?? collection?.name ?? meta.title}</h1>
        {collection && <span className="browser-sub">{describeFilter(collection.filter)}</span>}
        {view !== 'tags' && view !== 'search' && <span className="side-count">{rows.length}</span>}
        <span className="grow" />
        {confirm === 'empty' && linkWarning && <span className="browser-sub" role="status">{linkWarning}</span>}
        {group && (
          <button className="btn small" disabled={!canReopen} onClick={() => {
            if (s.reopenGroup(group.id)) useUi.getState().setView(null);
          }}>
            <FolderOpen size={14} /> {groupClosed ? 'Reopen group' : 'Reopen all'}
          </button>
        )}
        {view === 'trash' && trashIds.length > 0 &&
          (confirm === 'empty' ? (
            <button className="btn danger small" disabled={!checkedLinks} onClick={() => deleteForever(trashIds)}>
              Delete {trashIds.length} forever
            </button>
          ) : (
            <button className="btn small" onClick={() => { setDeleteLinks(null); setConfirm('empty'); }}>
              <Trash2 size={14} /> Empty Trash
            </button>
          ))}
        <button className="icon-btn" title="Back to notes (Esc)" onClick={() => useUi.getState().setView(null)}>
          <X size={16} />
        </button>
      </div>

      {view !== 'tags' && (
        <div className="browser-filters">
          <div className="browser-search">
            <Search size={15} />
            <input
              ref={searchBox}
              value={q}
              placeholder={view === 'search' ? 'Search all notes…' : `Filter ${meta.title.toLowerCase()}…`}
              onChange={(e) => setBrowserFilter({ text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && rows[0] && rows[0].n.status !== 'trashed') {
                  openNote(rows[0].n.id, view === 'search' && !rows[0].attachmentMatch ? q.trim() : undefined);
                }
              }}
            />
            {q && (
              <button className="icon-btn" onClick={() => setBrowserFilter({ text: '' })} aria-label="Clear">
                <X size={14} />
              </button>
            )}
          </div>
          {view === 'search' ? (
            <>
              <label className="check">
                <input type="checkbox" checked={withArchived} onChange={(e) => setBrowserOptions({ withArchived: e.target.checked })} /> Archive
              </label>
              <label className="check">
                <input type="checkbox" checked={withTrash} onChange={(e) => setBrowserOptions({ withTrash: e.target.checked })} /> Trash
              </label>
            </>
          ) : (
            view !== 'recent' &&
            view !== 'trash' && (
              <select value={sort} onChange={(e) => setBrowserOptions({ sort: e.target.value as Sort })} title="Sort">
                <option value="updated">Last edited</option>
                <option value="opened">Last opened</option>
                <option value="created">Created</option>
                <option value="title">Title</option>
              </select>
            )
          )}
        </div>
      )}

      {(view === 'library' || view === 'collection') && (
        <div className="browser-statuses" role="group" aria-label="Note status">
          <label className="check">
            <input
              type="checkbox"
              checked={statuses.length === NOTE_LIST_STATUSES.length}
              ref={(el) => { if (el) el.indeterminate = statuses.length > 0 && statuses.length < NOTE_LIST_STATUSES.length; }}
              onChange={(e) => setBrowserFilter({ statuses: e.target.checked ? EMPTY_FILTER.statuses : [] })}
            /> All notes
          </label>
          {NOTE_LIST_STATUSES.map(({ id, label }) => (
            <label key={id} className="check">
              <input type="checkbox" checked={statuses.includes(id)} onChange={(e) => setBrowserFilter({
                statuses: e.target.checked
                  ? NOTE_LIST_STATUSES.map((option) => option.id).filter((status) => status === id || statuses.includes(status))
                  : statuses.filter((status) => status !== id),
              })} /> {label}
            </label>
          ))}
        </div>
      )}

      {(view === 'library' || view === 'collection') && (
        <div className="browser-tags">
          <button className={`filter-tag${untagged ? ' on' : ''}`} onClick={() => setBrowserFilter(untagged ? { untagged: false } : { untagged: true, tags: [] })} title="Notes without tags">
            <span className="tag-chip plain">Untagged</span>
          </button>
          {allTags.slice(0, 24).map((t) => {
            const on = tagFilter.some((x) => x.toLowerCase() === t.toLowerCase());
            return (
              <button key={t} className={`filter-tag${on ? ' on' : ''}`} onClick={() => setBrowserFilter({ tags: on ? tagFilter.filter((x) => x.toLowerCase() !== t.toLowerCase()) : [...tagFilter, t], untagged: false })}>
                <TagChip name={t} />
              </button>
            );
          })}
          {tagFilter.length > 1 && (
            <div className="mini-seg">
              <button className={tagMode === 'and' ? 'on' : ''} onClick={() => setBrowserFilter({ tagMode: 'and' })} title="Notes with all selected tags">
                All
              </button>
              <button className={tagMode === 'or' ? 'on' : ''} onClick={() => setBrowserFilter({ tagMode: 'or' })} title="Notes with any selected tag">
                Any
              </button>
            </div>
          )}
          <span className="grow" />
          <div className="mini-seg">
            {(['all', 'rich', 'plain'] as const).map((k) => (
              <button key={k} className={kind === k ? 'on' : ''} onClick={() => setBrowserFilter({ kind: k })}>
                {k === 'all' ? 'All' : k === 'rich' ? 'Rich' : 'Plain'}
              </button>
            ))}
          </div>
          <button className={`filter-tag${imagesOnly ? ' on' : ''}`} onClick={() => setBrowserFilter({ imagesOnly: !imagesOnly })} title="Only notes with images">
            <ImageIcon size={14} />
          </button>
          <select value={days} onChange={(e) => setBrowserFilter({ days: Number(e.target.value) })} title="Edited within">
            <option value={0}>Any time</option>
            <option value={1}>Last 24 hours</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </select>
          <select value={scope} onChange={(e) => setBrowserFilter({ scope: e.target.value as 'saved' | 'all' })} title="Which notes">
            <option value="all">Any save status</option>
            <option value="saved">Saved to Library only</option>
          </select>
          {isFilterActive(currentFilter) && (
            <button className="btn small" onClick={() => setBrowserFilter(EMPTY_FILTER)}>Clear filters</button>
          )}
          {view === 'library' && isFilterActive(currentFilter) && (
            <button
              className="btn small"
              onClick={() =>
                useUi.getState().askText({
                  title: 'Save as Smart Collection',
                  label: `Name (shows ${describeFilter(currentFilter)})`,
                  initial: tagFilter.join(' + '),
                  confirmLabel: 'Save',
                  onSubmit: (name) => void saveCollection(name, currentFilter).then((c) => useUi.getState().setView('collection', c.id)),
                })
              }
            >
              <Layers size={14} /> Save as collection
            </button>
          )}
          {collection && collectionChanged && (
            <button className="btn small" onClick={() => void updateCollection(collection.id, currentFilter)}>
              Update collection
            </button>
          )}
        </div>
      )}

      {view === 'tags' ? (
        <TagsView />
      ) : (
        <div
          className="browser-list"
          onScroll={(e) => {
            // Render long lists in chunks as you scroll.
            const el = e.currentTarget;
            if (limit < rows.length && el.scrollTop + el.clientHeight > el.scrollHeight - 600) setLimit((l) => l + PAGE);
          }}
        >
          {rows.length === 0 && <div className="browser-empty">{(view === 'search' || view === 'group') && q.trim() ? 'No notes match.' : meta.empty}</div>}
          {canSelect && rows.length > 1 && (
            <label className="select-all">
              <span className="nr-check">
                <input
                  type="checkbox"
                  checked={allSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = sel.length > 0 && !allSelected;
                  }}
                  onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.n.id)))}
                />
              </span>
              {allSelected ? `All ${rows.length} selected` : `Select all ${rows.length}`}
            </label>
          )}
          {rows.slice(0, limit).map(({ n, snippet, attachmentMatch }) => {
            const checked = canSelect && selected.has(n.id);
            return (
              <div
                key={n.id}
                className={`note-row${checked ? ' checked' : ''}${n.status === 'trashed' ? ' trashed' : ''}`}
                onClick={(e) => {
                  if (canSelect && (e.ctrlKey || e.shiftKey || sel.length)) return toggle(n.id);
                  if (n.status !== 'trashed') openNote(n.id, view === 'search' && !attachmentMatch ? q.trim() : undefined);
                  else if (canSelect) toggle(n.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  showMenu(e.clientX, e.clientY, rowMenu(n));
                }}
              >
                {canSelect && (
                  <label className="nr-check" title="Select" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={checked} onChange={() => toggle(n.id)} aria-label="Select" />
                  </label>
                )}
                <NoteIcon note={n} size={16} />
                <div className="nr-main">
                  <div className="nr-title">
                    {displayTitle(n)}
                    {openIds.includes(n.id) && <span className="nr-badge">open</span>}
                    {attachmentMatch && <span className="nr-badge">attachment</span>}
                    {(view === 'library' || view === 'collection' || view === 'search' || view === 'group') && !canReopenGroupNote(n) && <span className="nr-badge">{n.status === 'archived' ? 'archived' : 'in trash'}</span>}
                  </div>
                  <div className="nr-snippet">{snippet ? <Snippet text={snippet} /> : excerpt(n, q)}</div>
                </div>
                {n.tags.length > 0 && (
                  <div className="nr-tags">
                    {n.tags.slice(0, 3).map((t) => (
                      <TagChip key={t} name={t} />
                    ))}
                    {n.tags.length > 3 && <span className="nr-more">+{n.tags.length - 3}</span>}
                  </div>
                )}
                <span className="nr-date" title={new Date(n.updatedAt).toLocaleString()}>
                  {view === 'trash' && n.trashedAt ? `deleted ${ago(n.trashedAt)}` : ago(n.updatedAt)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {sel.length > 0 && (
        <div className="bulk-bar">
          <span>{sel.length} selected</span>
          <span className="grow" />
          {view === 'library' && (
            <>
              <button className="btn small" onClick={() => useUi.getState().setBulkTagIds(sel)}>
                <Tag size={14} /> Apply tags…
              </button>
              <button className="btn small" disabled={!sel.some((id) => notes[id].tags.length)} onClick={() => useUi.getState().setBulkTagIds(sel, 'remove')}>
                <Tag size={14} /> Remove tags…
              </button>
              <button className="btn small" onClick={(e) => {
                const anchor = e.currentTarget.getBoundingClientRect();
                showMenu(anchor.left, anchor.top, groupChoices(sel, (name) => {
                  const count = `${sel.length} ${sel.length === 1 ? 'note' : 'notes'}`;
                  s.showToast(name ? `Moved ${count} to “${name}”` : `Removed ${count} from groups`);
                }));
              }}>
                <Folder size={14} /> Move to group…
              </button>
            </>
          )}
          {view === 'trash' ? (
            <>
              <button className="btn small" onClick={() => { s.restore(sel); setSelected(new Set()); }}>
                <Undo2 size={14} /> Restore
              </button>
              {confirm === 'delete' ? (
                <>
                  {linkWarning && <span className="browser-sub" role="status">{linkWarning}</span>}
                  <button className="btn danger small" disabled={!checkedLinks} onClick={() => deleteForever(sel)}>
                    Delete {sel.length} forever
                  </button>
                </>
              ) : (
                <button className="btn small" onClick={() => { setDeleteLinks(null); setConfirm('delete'); }}>
                  <Trash2 size={14} /> Delete forever…
                </button>
              )}
            </>
          ) : (
            <>
              {view === 'inbox' && (
                <button className="btn small" onClick={() => { sel.forEach((id) => s.saveToLibrary(id, { title: notes[id].title, tags: notes[id].tags, close: false })); setSelected(new Set()); }}>
                  <BookMarked size={14} /> Save to Library
                </button>
              )}
              {archivedSelection.length > 0 && (
                <button className="btn small" onClick={() => { s.restore(archivedSelection); setSelected(new Set()); }}>
                  <ArchiveRestore size={14} /> Restore
                </button>
              )}
              {activeSelection.length > 0 && (
                <button className="btn small" onClick={() => { s.archive(activeSelection); setSelected(new Set()); }}>
                  <Archive size={14} /> Archive
                </button>
              )}
              <button className="btn small" onClick={() => { s.trash(sel); setSelected(new Set()); }}>
                <Trash2 size={14} /> Trash
              </button>
            </>
          )}
          <button className="icon-btn" onClick={() => setSelected(new Set())} aria-label="Clear selection">
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
