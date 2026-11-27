import { BookMarked, FileType2, StickyNote } from 'lucide-react';
import type { Note } from '../types';

/** One glyph that carries both note kind and tab colour. */
export function NoteIcon({ note, size = 14 }: { note: Note; size?: number }) {
  const color = note.color ? `var(--tab-${note.color})` : undefined;
  const props = { size, strokeWidth: 2, className: 'note-icon', style: color ? { color } : undefined };
  if (note.format === 'plain') return <FileType2 {...props} />;
  if (note.status === 'library') return <BookMarked {...props} />;
  return <StickyNote {...props} />;
}
