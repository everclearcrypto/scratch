import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useEditorState } from '@tiptap/react';
import { getMarkRange, type Editor } from '@tiptap/core';
import {
  Bold, ChevronDown, Code, Highlighter, Image as ImageIcon, Italic, Link2, List, ListChecks, ListOrdered,
  Minus, Quote, SquareCode, Strikethrough, Table, Underline, Baseline, Redo2, Undo2, History, Paperclip, Search, Tag,
  Clock, BetweenHorizontalStart, BetweenHorizontalEnd, BetweenVerticalStart, BetweenVerticalEnd, Rows3, Columns3, Trash2, PanelTop, Unlink2,
} from 'lucide-react';
import { attachFiles } from '../lib/actions';
import { insertTimestamp } from '../lib/daily';
import { timestamp } from '../lib/time';
import { parseNoteLink } from '../lib/noteLinkSyntax';
import { useSettings } from '../state/settings';
import { LineNumbersButton, NoteTypeSwitch, wheelScrollsX } from './PlainToolbar';
import { useUi } from './uiStore';
import { useStore } from '../state/store';

const I = 16;

const TEXT_COLORS = ['default', 'muted', 'blue', 'violet', 'pink', 'red', 'orange', 'yellow', 'green', 'teal'] as const;
const HIGHLIGHTS = ['yellow', 'pink', 'violet', 'blue', 'green', 'orange'] as const;

function Btn({ on, title, onClick, children, disabled }: { on?: boolean; title: string; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      className={`tb-btn${on ? ' on' : ''}`}
      title={title}
      aria-pressed={on}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} // keep editor selection
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Popover({ anchor, onClose, children }: { anchor: DOMRect; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('mousedown', down, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="popover" style={{ left: Math.min(anchor.left, window.innerWidth - 260), top: anchor.bottom + 6 }}>
      {children}
    </div>
  );
}

type Pop = { kind: 'block' | 'color' | 'link' | 'time'; rect: DOMRect } | null;

function hasLink(editor: Editor) {
  const { doc, schema, selection } = editor.state;
  const link = schema.marks.link;
  if (selection.empty) return !!getMarkRange(selection.$from, link);
  let found = false;
  doc.nodesBetween(selection.from, selection.to, (node) => {
    if (link.isInSet(node.marks)) found = true;
    return !found;
  });
  return found;
}

export function Toolbar({ editor }: { editor: Editor }) {
  const [pop, setPop] = useState<Pop>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const st = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      task: e.isActive('taskList'),
      quote: e.isActive('blockquote'),
      codeBlock: e.isActive('codeBlock'),
      table: e.isActive('table'),
      link: hasLink(e),
      h: ([1, 2, 3] as const).find((level) => e.isActive('heading', { level })) ?? 0,
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const c = () => editor.chain().focus();
  const open = (kind: NonNullable<Pop>['kind']) => (ev: React.MouseEvent) =>
    setPop({ kind, rect: ev.currentTarget.getBoundingClientRect() });

  const blockLabel = st.h ? `Heading ${st.h}` : st.codeBlock ? 'Code' : 'Text';

  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting" onWheel={wheelScrollsX}>
      <Btn title="Undo (Ctrl+Z)" onClick={() => c().undo().run()} disabled={!st.canUndo}><Undo2 size={I} /></Btn>
      <Btn title="Redo (Ctrl+Y)" onClick={() => c().redo().run()} disabled={!st.canRedo}><Redo2 size={I} /></Btn>
      <span className="tb-sep" />
      <button className="tb-select" onMouseDown={(e) => e.preventDefault()} onClick={open('block')} title="Text style">
        <span>{blockLabel}</span>
        <ChevronDown size={13} />
      </button>
      <span className="tb-sep" />
      <Btn on={st.bold} title="Bold (Ctrl+B)" onClick={() => c().toggleBold().run()}><Bold size={I} /></Btn>
      <Btn on={st.italic} title="Italic (Ctrl+I)" onClick={() => c().toggleItalic().run()}><Italic size={I} /></Btn>
      <Btn on={st.underline} title="Underline (Ctrl+U)" onClick={() => c().toggleUnderline().run()}><Underline size={I} /></Btn>
      <Btn on={st.strike} title="Strikethrough (Ctrl+Shift+S)" onClick={() => c().toggleStrike().run()}><Strikethrough size={I} /></Btn>
      <button className="tb-btn" title="Text colour & highlight" onMouseDown={(e) => e.preventDefault()} onClick={open('color')}>
        <Baseline size={I} />
      </button>
      <span className="tb-sep" />
      <Btn on={st.bullet} title="Bulleted list" onClick={() => c().toggleBulletList().run()}><List size={I} /></Btn>
      <Btn on={st.ordered} title="Numbered list" onClick={() => c().toggleOrderedList().run()}><ListOrdered size={I} /></Btn>
      <Btn on={st.task} title="Checklist" onClick={() => c().toggleTaskList().run()}><ListChecks size={I} /></Btn>
      <span className="tb-sep" />
      <Btn on={st.quote} title="Quote" onClick={() => c().toggleBlockquote().run()}><Quote size={I} /></Btn>
      <Btn on={st.code} title="Inline code" onClick={() => c().toggleCode().run()}><Code size={I} /></Btn>
      <Btn on={st.codeBlock} title="Code block" onClick={() => c().toggleCodeBlock().run()}><SquareCode size={I} /></Btn>
      <button className={`tb-btn${st.link ? ' on' : ''}`} title="Link" onMouseDown={(e) => e.preventDefault()} onClick={open('link')}>
        <Link2 size={I} />
      </button>
      <span className="tb-sep" />
      <Btn title="Insert image" onClick={() => fileInput.current?.click()}><ImageIcon size={I} /></Btn>
      <Btn title="Insert table" onClick={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><Table size={I} /></Btn>
      <Btn title="Divider" onClick={() => c().setHorizontalRule().run()}><Minus size={I} /></Btn>
      <Btn title="Attach files" onClick={() => void attachFiles()}><Paperclip size={I} /></Btn>
      <button className="tb-btn" title="Insert date or time (Alt+Shift+D / Alt+Shift+T)" onMouseDown={(e) => e.preventDefault()} onClick={open('time')}>
        <Clock size={I} />
      </button>
      {st.table && (
        <>
          <span className="tb-sep" />
          <span className="tb-group-label">Table</span>
          <Btn title="Row above" onClick={() => c().addRowBefore().run()}><BetweenHorizontalStart size={I} /></Btn>
          <Btn title="Row below" onClick={() => c().addRowAfter().run()}><BetweenHorizontalEnd size={I} /></Btn>
          <Btn title="Column left" onClick={() => c().addColumnBefore().run()}><BetweenVerticalStart size={I} /></Btn>
          <Btn title="Column right" onClick={() => c().addColumnAfter().run()}><BetweenVerticalEnd size={I} /></Btn>
          <Btn title="Delete row" onClick={() => c().deleteRow().run()}><Rows3 size={I} /></Btn>
          <Btn title="Delete column" onClick={() => c().deleteColumn().run()}><Columns3 size={I} /></Btn>
          <Btn title="Toggle header row" onClick={() => c().toggleHeaderRow().run()}><PanelTop size={I} /></Btn>
          <Btn title="Delete table" onClick={() => c().deleteTable().run()}><Trash2 size={I} /></Btn>
        </>
      )}
      <span className="grow" />
      <Btn title="Find & replace (Ctrl+F)" onClick={() => useUi.getState().openFind('find')}><Search size={I} /></Btn>
      {useStore.getState().activeId && <LineNumbersButton id={useStore.getState().activeId!} />}
      <Btn title="Tags" onClick={() => { const id = useStore.getState().activeId; if (id) useUi.getState().setTagEdit(id); }}><Tag size={I} /></Btn>
      <Btn title="Version history (Ctrl+Shift+H)" onClick={() => { const id = useStore.getState().activeId; if (id) useUi.getState().setHistory(id); }}><History size={I} /></Btn>
      {useStore.getState().activeId && <NoteTypeSwitch id={useStore.getState().activeId!} />}

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={async (e) => {
          for (const file of Array.from(e.target.files ?? [])) {
            const src = await new Promise<string>((res) => {
              const r = new FileReader();
              r.onload = () => res(r.result as string);
              r.readAsDataURL(file);
            });
            c().setImage({ src, alt: file.name }).run();
          }
          e.target.value = '';
        }}
      />

      {pop?.kind === 'block' && (
        <Popover anchor={pop.rect} onClose={() => setPop(null)}>
          {[
            { label: 'Text', cls: 'pv-text', run: () => c().setParagraph().run() },
            { label: 'Heading 1', cls: 'pv-h1', run: () => c().setHeading({ level: 1 }).run() },
            { label: 'Heading 2', cls: 'pv-h2', run: () => c().setHeading({ level: 2 }).run() },
            { label: 'Heading 3', cls: 'pv-h3', run: () => c().setHeading({ level: 3 }).run() },
            { label: 'Code block', cls: 'pv-code', run: () => c().setCodeBlock().run() },
          ].map((o) => (
            <button key={o.label} className={`pv-item ${o.cls}`} onMouseDown={(e) => e.preventDefault()} onClick={() => { o.run(); setPop(null); }}>
              {o.label}
            </button>
          ))}
        </Popover>
      )}

      {pop?.kind === 'color' && (
        <Popover anchor={pop.rect} onClose={() => setPop(null)}>
          <div className="pv-label">Text</div>
          <div className="pv-swatches">
            {TEXT_COLORS.map((name) => (
              <button
                key={name}
                className="pv-swatch text"
                title={name}
                style={{ color: name === 'default' ? 'var(--text)' : `var(--tc-${name})` }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (name === 'default') c().unsetColor().run();
                  else c().setColor(`var(--tc-${name})`).run();
                  setPop(null);
                }}
              >
                A
              </button>
            ))}
          </div>
          <div className="pv-label">Highlight</div>
          <div className="pv-swatches">
            <button className="pv-swatch none" title="None" onMouseDown={(e) => e.preventDefault()} onClick={() => { c().unsetHighlight().run(); setPop(null); }}>
              <Highlighter size={14} />
            </button>
            {HIGHLIGHTS.map((name) => (
              <button
                key={name}
                className="pv-swatch"
                title={name}
                style={{ background: `var(--hl-${name})` }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  c().setHighlight({ color: `var(--hl-${name})` }).run();
                  setPop(null);
                }}
              />
            ))}
          </div>
        </Popover>
      )}

      {pop?.kind === 'time' && (
        <Popover anchor={pop.rect} onClose={() => setPop(null)}>
          {(['date', 'time', 'both'] as const).map((k) => (
            <button key={k} className="pv-item pv-time" onMouseDown={(e) => e.preventDefault()} onClick={() => { insertTimestamp(k); setPop(null); }}>
              <span>{k === 'date' ? 'Date' : k === 'time' ? 'Time' : 'Date & time'}</span>
              <small>{timestamp(k, new Date(), useSettings.getState().dateFormat, useSettings.getState().timeFormat)}</small>
            </button>
          ))}
        </Popover>
      )}

      {pop?.kind === 'link' && (
        <Popover anchor={pop.rect} onClose={() => setPop(null)}>
          <form
            className="pv-link"
            onSubmit={(e) => {
              e.preventDefault();
              const url = new FormData(e.currentTarget).get('url')?.toString().trim() ?? '';
              if (!url) c().extendMarkRange('link').unsetLink().run();
              else c().extendMarkRange('link').setLink({ href: parseNoteLink(url) || /^[a-z]+:/i.test(url) ? url : `https://${url}` }).run();
              setPop(null);
            }}
          >
            <input name="url" autoFocus placeholder="Paste a link…" defaultValue={editor.getAttributes('link').href ?? ''} />
            <button type="submit">Apply</button>
          </form>
          <button className="pv-item" onClick={() => {
            setPop(null);
            useUi.getState().setNoteLinkSource(useStore.getState().activeId);
          }}><Link2 size={14} /> Link to a Scratch note…</button>
          {st.link && (
            <button type="button" className="pv-item" onClick={() => {
              c().extendMarkRange('link').unsetLink().run();
              setPop(null);
            }}><Unlink2 size={14} /> Remove link</button>
          )}
        </Popover>
      )}
    </div>
  );
}
