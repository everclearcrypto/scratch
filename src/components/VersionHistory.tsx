import { useEffect, useMemo, useState } from 'react';
import { EditorContent, useEditor, type JSONContent } from '@tiptap/react';
import { BookmarkPlus, Copy, FilePlus2, History, RotateCcw, Tag, X } from 'lucide-react';
import { useStore, contentToNote } from '../state/store';
import { useEditors } from '../editor/editorRegistry';
import { richExtensions } from '../editor/extensions';
import { backend, type Revision, type RevisionMeta } from '../persist/backend';
import { flushAll } from '../persist/autosave';
import { displayTitle } from '../lib/notes';
import { diffLines, diffStats } from '../lib/diff';
import { isTauri } from '../lib/platform';
import { useUi } from './uiStore';

const REASON: Record<RevisionMeta['reason'], string> = {
  auto: 'Autosaved',
  'large-change': 'Before a big change',
  'before-restore': 'Before a restore',
  'before-convert': 'Before changing type',
  'before-sync': 'Before a sync update',
  'before-append': 'Before appending a capture',
  manual: 'Saved by you',
};

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const day = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const full = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function dayLabel(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  const yest = new Date();
  yest.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yest.toDateString()) return 'Yesterday';
  return day.format(d);
}

function ReadOnlyDoc({ doc }: { doc: JSONContent }) {
  const extensions = useMemo(() => richExtensions(), []);
  const editor = useEditor({ extensions, content: doc, editable: false }, [doc]);
  return <EditorContent editor={editor} className="history-doc" />;
}

export function VersionHistory() {
  const noteId = useUi((s) => s.historyId);
  const close = () => useUi.getState().setHistory(null);
  const note = useStore((s) => (noteId ? s.notes[noteId] : undefined));
  const [list, setList] = useState<RevisionMeta[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [rev, setRev] = useState<Revision | null>(null);
  const [mode, setMode] = useState<'preview' | 'compare'>('preview');
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async (id: string, select?: number) => {
    const revs = await backend.listRevisions(id);
    setList(revs);
    setSelected(select ?? revs[0]?.id ?? null);
  };

  useEffect(() => {
    if (!noteId) return;
    setList(null);
    setSelected(null); // so re-selecting the same version after reopening loads it again
    setRev(null);
    setMode('preview');
    setError(null);
    setConfirmReplace(false);
    if (!isTauri) {
      setList([]);
      return;
    }
    // Make sure "now" is what's on disk before comparing against it.
    void flushAll()
      .then(() => refresh(noteId))
      .catch((e) => setError(String(e)));
  }, [noteId]);

  useEffect(() => {
    setConfirmReplace(false);
    setNaming(null);
    if (selected === null) return setRev(null);
    void backend.getRevision(selected).then(setRev);
  }, [selected]);

  const diff = useMemo(() => (rev && note && mode === 'compare' ? diffLines(rev.plainText, note.plain) : null), [rev, note, mode]);
  const parsed = useMemo(() => (rev ? contentToNote(rev.format, rev.content) : null), [rev]);

  if (!noteId || !note) return null;
  const title = displayTitle(note);
  const toast = useStore.getState().showToast;

  const saveNow = async (label?: string) => {
    await flushAll();
    const id = await backend.snapshotNote(noteId, 'manual', label);
    if (id) await refresh(noteId, id);
    toast(label ? `Saved version “${label}”` : 'Saved a version');
  };

  const restoreAsNew = () => {
    if (!rev || !parsed) return;
    const stamp = full.format(new Date(rev.createdAt));
    useStore.getState().addNotes([
      { title: `${rev.title ?? title} (from ${stamp})`, format: parsed.format, rich: parsed.rich, plain: rev.plainText || parsed.plain },
    ]);
    close();
    toast('Opened the old version as a new note');
  };

  const replaceCurrent = async () => {
    if (!rev || !parsed) return;
    try {
      await flushAll();
      await backend.snapshotNote(noteId, 'before-restore'); // the current text stays recoverable
      const live = useEditors.getState().map[noteId];
      if (live && !live.isDestroyed && parsed.format === 'rich' && note.format === 'rich' && parsed.rich) {
        live.commands.setContent(parsed.rich, { emitUpdate: true }); // Ctrl+Z undoes this too
      } else {
        useStore.getState().replaceContent(noteId, rev.format, rev.content, rev.plainText);
      }
      close();
      toast('Restored. The previous text was saved as a version.');
    } catch (e) {
      setError(String(e));
    }
  };

  const groups: { label: string; items: RevisionMeta[] }[] = [];
  for (const r of list ?? []) {
    const label = dayLabel(r.createdAt);
    if (groups.at(-1)?.label !== label) groups.push({ label, items: [] });
    groups.at(-1)!.items.push(r);
  }

  return (
    <div className="overlay" onMouseDown={close} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="modal wide history" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Version history">
        <div className="drawer-head">
          <h2>
            <History size={17} className="head-icon" />
            Version history <span className="head-sub">· {title}</span>
          </h2>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="history-body">
          <aside className="history-list">
            <button className="btn wide save-version" onClick={() => void saveNow()} disabled={!isTauri}>
              <BookmarkPlus size={15} /> Save version now
            </button>
            {list && list.length === 0 && (
              <p className="setting-hint">
                No earlier versions yet. Scratch saves one automatically when you come back to a note after a break, every 10 minutes
                while you edit, and before big deletions.
              </p>
            )}
            {groups.map((g) => (
              <div key={g.label}>
                <div className="history-day">{g.label}</div>
                {g.items.map((r) => (
                  <button key={r.id} className={`history-item${r.id === selected ? ' sel' : ''}`} onClick={() => setSelected(r.id)}>
                    <span className="hi-top">
                      <span className="hi-time">{time.format(new Date(r.createdAt))}</span>
                      {r.label ? <span className="hi-label">{r.label}</span> : <span className={`hi-reason r-${r.reason}`}>{REASON[r.reason]}</span>}
                    </span>
                    <span className="hi-preview">{r.preview.replace(/\s+/g, ' ').trim() || 'Empty'}</span>
                  </button>
                ))}
              </div>
            ))}
          </aside>

          <section className="history-view">
            {error && <p className="import-error">{error}</p>}
            {rev && parsed ? (
              <>
                <div className="history-toolbar">
                  <div className="mini-seg">
                    <button className={mode === 'preview' ? 'on' : ''} onClick={() => setMode('preview')}>
                      This version
                    </button>
                    <button className={mode === 'compare' ? 'on' : ''} onClick={() => setMode('compare')}>
                      Compare with now
                    </button>
                  </div>
                  {diff && (
                    <span className="diff-stats">
                      <b className="add">+{diffStats(diff).added}</b> <b className="del">−{diffStats(diff).removed}</b> lines since
                    </span>
                  )}
                  <span className="grow" />
                  {naming === null ? (
                    <button className="btn ghost small" onClick={() => setNaming(list?.find((r) => r.id === rev.id)?.label ?? '')}>
                      <Tag size={14} /> Name it
                    </button>
                  ) : (
                    <form
                      className="name-form"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await backend.labelRevision(rev.id, naming.trim() || null);
                        setNaming(null);
                        await refresh(noteId, rev.id);
                      }}
                    >
                      <input autoFocus value={naming} placeholder="Name this version" onChange={(e) => setNaming(e.target.value)} />
                      <button className="btn small" type="submit">
                        Save
                      </button>
                    </form>
                  )}
                </div>
                <div className="history-content">
                  {mode === 'preview' ? (
                    parsed.format === 'rich' && parsed.rich ? (
                      <ReadOnlyDoc doc={parsed.rich} />
                    ) : (
                      <pre className="history-plain">{parsed.plain}</pre>
                    )
                  ) : diff ? (
                    <div className="diff">
                      {diff.map((l, i) => (
                        <div key={i} className={`dl ${l.kind}`}>
                          <span className="dl-sign">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                          <span>{l.text || ' '}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="setting-hint">This note is too long to compare line by line.</p>
                  )}
                </div>
              </>
            ) : (
              list && list.length > 0 && <p className="setting-hint">Pick a version on the left.</p>
            )}
          </section>
        </div>

        <div className="modal-actions">
          {rev && (
            <>
              <button className="btn ghost" onClick={() => void navigator.clipboard.writeText(rev.plainText).then(() => toast('Copied version text'))}>
                <Copy size={15} /> Copy text
              </button>
              <span className="grow" />
              {confirmReplace ? (
                <button className="btn danger" onClick={() => void replaceCurrent()}>
                  <RotateCcw size={15} /> Replace current text
                </button>
              ) : (
                <button className="btn" onClick={() => setConfirmReplace(true)} title="The current text is saved as a version first">
                  <RotateCcw size={15} /> Replace current…
                </button>
              )}
              <button className="btn primary" onClick={restoreAsNew}>
                <FilePlus2 size={15} /> Restore as new note
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
