import { Archive, Pin, Trash2, X } from 'lucide-react';
import { useSettings } from '../state/settings';
import { useStore } from '../state/store';

/** Archive · Trash · Close at the end of a tab or sidebar row. Archive and Trash
 *  appear on hover over the end of the title, so tabs don't change width. */
export function NoteActions({ id, title, pinned, kind }: { id: string; title: string; pinned: boolean; kind: 'tab' | 'row' }) {
  const quick = useSettings((s) => s.showQuickActions);
  const stop = {
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
    onDoubleClick: (e: React.MouseEvent) => e.stopPropagation(),
  };
  const s = useStore.getState;
  return (
    <span className={`note-actions ${kind}-actions`}>
      {quick && !pinned && (
        <>
          <button className="na-btn na-quick" title="Archive (keeps it, out of the way)" aria-label={`Archive ${title}`} {...stop} onClick={() => s().archive([id])}>
            <Archive size={12} strokeWidth={2.25} />
          </button>
          <button className="na-btn na-quick na-trash" title="Move to Trash" aria-label={`Move ${title} to Trash`} {...stop} onClick={() => s().trash([id])}>
            <Trash2 size={12} strokeWidth={2.25} />
          </button>
        </>
      )}
      {pinned ? (
        <Pin size={11} className="na-pin" />
      ) : (
        <button className="na-btn na-close" title="Close (Ctrl+W)" aria-label={`Close ${title}`} {...stop} onClick={() => s().close(id)}>
          <X size={12} strokeWidth={2.25} />
        </button>
      )}
    </span>
  );
}
