import type { JSONContent } from '@tiptap/react';

/** Organisational status. Independent of whether the note is open in a tab. */
export type NoteStatus = 'scratch' | 'library' | 'archived' | 'trashed';
export type NoteFormat = 'rich' | 'plain';
export type TabColor = 'blue' | 'violet' | 'pink' | 'red' | 'orange' | 'yellow' | 'green' | 'teal';

export const TAB_COLORS: TabColor[] = ['blue', 'violet', 'pink', 'red', 'orange', 'yellow', 'green', 'teal'];

export interface Note {
  id: string;
  /** Manual title. null means the title is derived from the first line. */
  title: string | null;
  /** Number used for "Untitled N" while the note has no title and no text. */
  untitledNumber: number;
  format: NoteFormat;
  /** Rich document (TipTap/ProseMirror JSON). null for plain notes. */
  rich: JSONContent | null;
  /** Plain-text body for plain notes; derived text for rich notes (titles, counts, search). */
  plain: string;
  status: NoteStatus;
  tags: string[];
  pinned: boolean;
  color: TabColor | null;
  createdAt: number;
  updatedAt: number;
  openedAt: number;
  /** When moved to Trash, and the status to restore to. */
  trashedAt: number | null;
  prevStatus: NoteStatus | null;
  /** From the database, for notes whose content isn't loaded. */
  hasImages?: boolean;
  /** Syntax colouring for plain-text notes (null = none). */
  syntax?: string | null;
  /** Line numbers for this note; null/undefined follows the setting for its kind. */
  lineNumbers?: boolean | null;
  /** Sidebar group (null/undefined = loose). Kept while the note is closed. */
  groupId?: string | null;
  /** Conflict copies: the note this came from, and the PC it was edited on. */
  conflictOf?: string | null;
  conflictDevice?: string | null;
  /** Whether `rich`/`plain` hold the full content (closed notes load lazily). */
  loaded: boolean;
}

/** A named, coloured group of notes in the sidebar (and tab bar). */
export interface NoteGroup {
  id: string;
  name: string;
  color: TabColor | null;
}

/** A new note's content, used by imports and "open file". */
export interface NoteDraft {
  title: string | null;
  format: NoteFormat;
  rich: import('@tiptap/react').JSONContent | null;
  plain: string;
}
