import type { Extensions } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { HexSwatch } from './hexSwatch';
import { ScratchImage } from './images';
import { FindReplace } from './find';
import { FileAttachment, type FileAttachmentOptions } from './fileAttachment';
import { NOTE_LINK_SCHEME, parseNoteLink } from '../lib/noteLinkSyntax';

export interface RichOptions extends Partial<FileAttachmentOptions> {
  onCopyHex?: (hex: string) => void;
}

/** The one schema used by live editors, headless import/export and tests. */
export function richExtensions(opts: RichOptions | ((hex: string) => void) = {}): Extensions {
  const o: RichOptions = typeof opts === 'function' ? { onCopyHex: opts } : opts;
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      undoRedo: { depth: 1000, newGroupDelay: 500 },
      link: {
        openOnClick: false, autolink: true, defaultProtocol: 'https', protocols: [NOTE_LINK_SCHEME],
        isAllowedUri: (href, ctx) => href.toLowerCase().startsWith(`${NOTE_LINK_SCHEME}:`)
          ? !!parseNoteLink(href)
          : ctx.defaultValidate(href),
      },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    ScratchImage.configure({
      allowBase64: true,
      resize: { enabled: true, directions: ['left', 'right', 'bottom-right'], minWidth: 48, alwaysPreserveAspectRatio: true },
    }),
    FileAttachment.configure({ onOpen: o.onOpen ?? (() => {}), onSaveAs: o.onSaveAs ?? (() => {}) }),
    Placeholder.configure({ placeholder: 'Start typing…' }),
    TextStyle,
    Color,
    Highlight.configure({ multicolor: true }),
    Table.configure({ resizable: true }),
    TableRow,
    TableHeader,
    TableCell,
    HexSwatch.configure({ onCopy: o.onCopyHex ?? (() => {}) }),
    FindReplace,
  ];
}
