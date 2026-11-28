import { useEffect, useMemo, useRef } from 'react';
import { ArrowLeftRight, FileType2, FileUp, Import, StickyNote, X } from 'lucide-react';
import { NoteIcon } from './NoteIcon';
import { displayTitle } from '../lib/notes';
import type { Note } from '../types';
import { useStore } from '../state/store';
import { useSettings } from '../state/settings';
import { getFindTarget, useEditors } from '../editor/editorRegistry';
import { ensureLoaded } from '../persist/boot';
import { isTauri } from '../lib/platform';
import { openFiles } from '../lib/actions';
import { EditorPane } from './EditorPane';
import { PlainPane } from './PlainPane';
import { TabBar } from './TabBar';
import { Toolbar } from './Toolbar';
import { Logo } from './Logo';
import { useUi } from './uiStore';
import { Browser } from './Browser';
import { GroupsPage } from './GroupsPage';
import { NoteTags } from './NoteTags';
import { PlainToolbar } from './PlainToolbar';
import { FindBar } from './FindBar';
import { ConflictBanner } from './Conflicts';

/** How many recently used notes keep a live editor (preserves undo, cursor, scroll). */
const LIVE_EDITORS = 8;

function EmptyState() {
  const newNote = useStore((s) => s.newNote);
  const hasAnyNotes = useStore((s) => Object.keys(s.notes).length > 0);
  const setImport = useUi((s) => s.setImport);
  return (
    <div className="empty" onDoubleClick={(e) => e.target === e.currentTarget && newNote()}>
      <div className="empty-mark">
        <Logo size={56} />
      </div>
      <h1>{hasAnyNotes ? 'Nothing open' : 'Welcome to Scratch'}</h1>
      <p>Start a note and just type. Everything saves as you go.</p>
      <div className="empty-actions">
        <button className="btn primary" onClick={() => newNote('rich')}>
          <StickyNote size={16} /> New note <kbd>Ctrl N</kbd>
        </button>
        <button className="btn" onClick={() => newNote('plain')}>
          <FileType2 size={16} /> Plain text
        </button>
      </div>
      {isTauri && (
        <div className="empty-actions secondary">
          <button className="btn ghost" onClick={() => setImport(true)}>
            <Import size={15} /> Import Notepad++ tabs
          </button>
          <button className="btn ghost" onClick={() => void openFiles()}>
            <FileUp size={15} /> Open files
          </button>
        </div>
      )}
    </div>
  );
}

/** Right-hand note in split view. Editable; the toolbar stays with the left note. */
function SplitCard({ note, hidden }: { note: Note; hidden: boolean }) {
  return (
    <div className="editor-card split-card" hidden={hidden}>
      <div className="split-head">
        <NoteIcon note={note} size={14} />
        <span className="split-title">{displayTitle(note)}</span>
        <span className="grow" />
        <button
          className="icon-btn small"
          title="Make this the main note"
          onClick={() => {
            const cur = useStore.getState().activeId;
            useStore.getState().activate(note.id);
            useUi.getState().setSplit(cur && cur !== note.id ? cur : null);
          }}
        >
          <ArrowLeftRight size={14} />
        </button>
        <button className="icon-btn small" title="Close split view" onClick={() => useUi.getState().setSplit(null)}>
          <X size={14} />
        </button>
      </div>
      <div className="panes">
        {note.format === 'plain' ? (
          <PlainPane key={`split-${note.id}`} noteId={note.id} active secondary />
        ) : (
          <EditorPane key={`split-${note.id}`} noteId={note.id} active secondary />
        )}
      </div>
    </div>
  );
}

export function Workspace() {
  const openIds = useStore((s) => s.openIds);
  const hasGroups = useStore((s) => Object.keys(s.groups).some((id) => !s.closedGroups[id]));
  const activeId = useStore((s) => s.activeId);
  const activeNote = useStore((s) => (s.activeId ? s.notes[s.activeId] : undefined));
  const meta = useStore((s) => s.openIds.map((id) => `${s.notes[id]?.format ?? 'rich'}:${s.notes[id]?.loaded ? 1 : 0}`).join(','));
  const activeEditor = useEditors((s) => (activeId ? s.map[activeId] : undefined));
  const showTabs = useSettings((s) => s.showTabs);
  const showToolbar = useSettings((s) => s.showToolbar);
  const view = useUi((s) => s.view);
  const focusMode = useUi((s) => s.focusMode);
  const browsing = !!view && !focusMode;
  const lru = useRef<string[]>([]);
  const splitId = useUi((s) => s.splitId);
  const splitNote = useStore((s) => (splitId ? s.notes[splitId] : undefined));

  // Split view closes when its note is closed or becomes the main note.
  useEffect(() => {
    if (splitId && (splitId === activeId || !openIds.includes(splitId))) useUi.getState().setSplit(null);
    else if (splitNote && !splitNote.loaded) void ensureLoaded(splitNote.id);
  }, [splitId, activeId, openIds, splitNote]);

  // The tag editor belongs to the note it was opened on.
  useEffect(() => {
    const t = useUi.getState().tagEditId;
    if (t && t !== activeId) useUi.getState().setTagEdit(null);
  }, [activeId]);

  // Closed notes load their content on first open.
  useEffect(() => {
    if (activeNote && !activeNote.loaded) void ensureLoaded(activeNote.id);
  }, [activeNote]);

  useEffect(() => {
    if (!focusMode || !activeId) return;
    const frame = requestAnimationFrame(() => getFindTarget(activeId)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [focusMode, activeId, activeNote?.loaded]);

  const info = useMemo(() => {
    const list = meta.split(',');
    return Object.fromEntries(openIds.map((id, i) => [id, { format: list[i]?.split(':')[0], loaded: list[i]?.endsWith(':1') }]));
  }, [meta, openIds]);

  const mounted = useMemo(() => {
    let m = lru.current.filter((id) => openIds.includes(id));
    if (activeId) m = [activeId, ...m.filter((id) => id !== activeId)];
    m = m.slice(0, LIVE_EDITORS);
    lru.current = m;
    return [...m].sort(); // stable DOM order; visibility is toggled, never re-parented
  }, [activeId, openIds]);

  return (
    <section className={`workspace${showTabs && !focusMode ? '' : ' no-tabs'}`}>
      {(openIds.length > 0 || hasGroups) && showTabs && <TabBar />}
      {view ? (
        <div className={`editor-card browser-card${view === 'groups' ? ' groups-card' : ''}`} hidden={!browsing}>
          {view === 'groups' ? <GroupsPage /> : <Browser view={view} />}
        </div>
      ) : null}
      {openIds.length === 0 ? (
        !browsing && <EmptyState />
      ) : (
        // Hidden (not unmounted) while a list view is open, so editors keep their undo history.
        <div className="cards" hidden={browsing}>
        <div className="editor-card">
          {showToolbar && !focusMode &&
            (activeNote?.format === 'rich' && activeEditor && !activeEditor.isDestroyed ? (
              <Toolbar editor={activeEditor} />
            ) : activeNote?.format === 'plain' ? (
              <PlainToolbar id={activeNote.id} />
            ) : (
              <div className="toolbar" />
            ))}
          {activeNote?.conflictOf && <ConflictBanner note={activeNote} />}
          <FindBar />
          {activeNote && <NoteTags note={activeNote} />}
          <div className="panes">
            {mounted
              .filter((id) => info[id]?.loaded)
              .map((id) =>
                info[id].format === 'plain' ? (
                  <PlainPane key={id} noteId={id} active={id === activeId} />
                ) : (
                  <EditorPane key={id} noteId={id} active={id === activeId} />
                ),
              )}
          </div>
        </div>
        {splitNote?.loaded && <SplitCard note={splitNote} hidden={focusMode} />}
        </div>
      )}
    </section>
  );
}
