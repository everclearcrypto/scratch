import { LayoutTemplate, Pencil, Trash2 } from 'lucide-react';
import { deleteTemplate, renameTemplate, useTemplates } from '../state/templates';
import { useUi } from './uiStore';

/** Settings → Editor: manage templates (created from a note's right-click menu). */
export function TemplatesList() {
  const list = useTemplates((t) => t.list);
  return (
    <>
      <div className="sheet-label">Templates</div>
      {list.length === 0 ? (
        <p className="setting-hint">
          Right-click any note → <b>Save as template…</b>. Use it later from the arrow next to + (or the command palette). {'{{date}}'}, {'{{time}}'} and{' '}
          {'{{weekday}}'} are filled in.
        </p>
      ) : (
        <div className="backup-list">
          {list.map((t) => (
            <div key={t.id} className="backup-row">
              <LayoutTemplate size={14} />
              <span className="bk-when">{t.name}</span>
              <span className="bk-size">{t.format === 'rich' ? 'rich' : 'plain'}</span>
              <button
                className="icon-btn small"
                title="Rename"
                onClick={() =>
                  useUi.getState().askText({ title: 'Rename template', label: 'Name', initial: t.name, confirmLabel: 'Rename', onSubmit: (n) => void renameTemplate(t.id, n) })
                }
              >
                <Pencil size={13} />
              </button>
              <button className="icon-btn small" title="Delete template" onClick={() => void deleteTemplate(t.id)}>
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
