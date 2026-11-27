import { Archive } from 'lucide-react';
import { useSettings } from '../state/settings';
import { useStore } from '../state/store';

/** Next to a tab's close button: put the note in the Archive (closes it; Undo in the toast). */
export function ArchiveButton({ id, title, className }: { id: string; title: string; className: string }) {
  const show = useSettings((s) => s.showArchiveButton);
  if (!show) return null;
  return (
    <button
      className={className}
      title="Archive (keeps it, out of the way)"
      aria-label={`Archive ${title}`}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={() => useStore.getState().archive([id])}
    >
      <Archive size={12} strokeWidth={2.25} />
    </button>
  );
}
