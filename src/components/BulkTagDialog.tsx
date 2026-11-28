import { useState } from 'react';
import { Tag } from 'lucide-react';
import { cleanTags, useStore } from '../state/store';
import { TagInput, useAllTags } from './TagInput';
import { useUi } from './uiStore';

export function BulkTagDialog() {
  const ids = useUi((s) => s.bulkTagIds);
  return ids ? <BulkTagForm ids={ids} /> : null;
}

function BulkTagForm({ ids }: { ids: string[] }) {
  const [tags, setTags] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const all = useAllTags();
  const close = () => useUi.getState().setBulkTagIds(null);
  const name = draft.trim().replace(/\s+/g, ' ');
  const additions = cleanTags([...tags, all.find((tag) => tag.toLowerCase() === name.toLowerCase()) ?? name]);
  const apply = () => {
    const s = useStore.getState();
    const count = s.addTags(ids, additions);
    close();
    s.showToast(count ? `Tags added to ${count} ${count === 1 ? 'note' : 'notes'}` : 'Selected notes already have these tags');
  };
  return (
    <div className="overlay" onMouseDown={close}>
      <div className="modal small bulk-tag-dialog" role="dialog" aria-modal="true" aria-label="Apply tags"
        onMouseDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <div className="drawer-head"><h2><Tag size={17} className="head-icon" /> Apply tags</h2></div>
        <div className="form">
          <p className="setting-hint">Add tags to {ids.length} selected {ids.length === 1 ? 'note' : 'notes'}.</p>
          <TagInput value={tags} onChange={setTags} onDraftChange={setDraft} autoFocus />
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={close}>Cancel</button>
          <button className="btn primary" disabled={!additions.length} onClick={apply}>Apply tags</button>
        </div>
      </div>
    </div>
  );
}
