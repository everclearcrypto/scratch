import { useCallback, useEffect, useRef, useState } from 'react';
import { CaseSensitive, ChevronDown, ChevronUp, Regex, Replace, ReplaceAll, WholeWord, X } from 'lucide-react';
import { useStore } from '../state/store';
import { getFindTarget } from '../editor/editorRegistry';
import type { FindQuery, FindStats } from '../editor/find';
import { useUi } from './uiStore';

/** Ctrl+F / Ctrl+H. Works the same for rich and plain notes. */
export function FindBar() {
  const find = useUi((s) => s.find);
  const activeId = useStore((s) => s.activeId);
  const [text, setText] = useState('');
  const [replacement, setReplacement] = useState('');
  const [opts, setOpts] = useState({ caseSensitive: false, wholeWord: false, regex: false });
  const [stats, setStats] = useState<FindStats>({ total: 0, current: 0 });
  const [showReplace, setShowReplace] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const query = useCallback((): FindQuery => ({ text, ...opts }), [text, opts]);
  const target = () => getFindTarget(activeId);

  // Open / re-focus (Ctrl+F again selects the field).
  useEffect(() => {
    if (!find) return;
    setShowReplace(find.mode === 'replace');
    if (find.seed && !find.seed.includes('\n')) setText(find.seed);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
  }, [find]);

  // Re-run the search whenever the query, options or note change.
  useEffect(() => {
    if (!find) return;
    const t = getFindTarget(activeId);
    if (t) setStats(t.setQuery(text ? query() : null));
  }, [find, text, opts, activeId, query]);

  // Clear highlights when the bar closes.
  useEffect(() => {
    if (find) return;
    getFindTarget(activeId)?.setQuery(null);
  }, [find, activeId]);

  if (!find) return null;
  const close = () => {
    useUi.getState().closeFind();
    target()?.focus();
  };
  const step = (dir: 1 | -1) => {
    const t = target();
    if (t) setStats(t.step(dir));
  };
  const toggle = (k: keyof typeof opts) => setOpts((o) => ({ ...o, [k]: !o[k] }));

  const status = stats.error
    ? 'Invalid pattern'
    : !text
      ? ''
      : stats.total === 0
        ? 'No results'
        : `${stats.current || '–'} of ${stats.total >= 10000 ? '10,000+' : stats.total}`;

  return (
    <div className="find-bar" onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), close())}>
      <div className="find-row">
        <button className="icon-btn small" title={showReplace ? 'Hide replace' : 'Replace (Ctrl+H)'} onClick={() => setShowReplace((v) => !v)}>
          <Replace size={14} />
        </button>
        <div className={`find-field${stats.error ? ' error' : ''}`}>
          <input
            ref={input}
            value={text}
            placeholder="Find"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                step(e.shiftKey ? -1 : 1);
              }
            }}
          />
          <button className={`opt${opts.caseSensitive ? ' on' : ''}`} title="Match case" onClick={() => toggle('caseSensitive')}>
            <CaseSensitive size={15} />
          </button>
          <button className={`opt${opts.wholeWord ? ' on' : ''}`} title="Whole words" onClick={() => toggle('wholeWord')}>
            <WholeWord size={15} />
          </button>
          <button className={`opt${opts.regex ? ' on' : ''}`} title="Regular expression" onClick={() => toggle('regex')}>
            <Regex size={15} />
          </button>
        </div>
        <span className={`find-status${stats.total === 0 && text ? ' none' : ''}`} title={stats.error}>
          {status}
        </span>
        <button className="icon-btn small" title="Previous (Shift+Enter)" onClick={() => step(-1)} disabled={!stats.total}>
          <ChevronUp size={15} />
        </button>
        <button className="icon-btn small" title="Next (Enter)" onClick={() => step(1)} disabled={!stats.total}>
          <ChevronDown size={15} />
        </button>
        <button className="icon-btn small" title="Close (Esc)" onClick={close}>
          <X size={15} />
        </button>
      </div>
      {showReplace && (
        <div className="find-row">
          <span className="find-indent" />
          <div className="find-field">
            <input
              value={replacement}
              placeholder={opts.regex ? 'Replace ($1 for groups)' : 'Replace'}
              onChange={(e) => setReplacement(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const t = target();
                  if (t) setStats(t.replaceOne(replacement));
                }
              }}
            />
          </div>
          <button
            className="btn small"
            disabled={!stats.total}
            onClick={() => {
              const t = target();
              if (t) setStats(t.replaceOne(replacement));
            }}
          >
            <Replace size={14} /> Replace
          </button>
          <button
            className="btn small"
            disabled={!stats.total}
            onClick={() => {
              const t = target();
              if (!t) return;
              const n = t.replaceAll(replacement);
              setStats(t.setQuery(query()));
              useStore.getState().showToast(`Replaced ${n} ${n === 1 ? 'match' : 'matches'} · Ctrl+Z to undo`);
            }}
          >
            <ReplaceAll size={14} /> All
          </button>
        </div>
      )}
    </div>
  );
}
