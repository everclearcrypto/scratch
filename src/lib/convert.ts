import type { JSONContent } from '@tiptap/react';
import { noteLinkPattern, parseNoteLink } from './noteLinkSyntax';

// Plain text <-> rich document conversions that need no editor instance.

/** Rich document -> readable plain text, keeping list markers and checkboxes. */
export function docToText(doc: JSONContent | null | undefined, keepNoteLinks = false): string {
  if (!doc) return '';
  const lines: string[] = [];

  const inline = (n: JSONContent): string => {
    if (n.type === 'text') {
      const text = n.text ?? '';
      const href = keepNoteLinks ? n.marks?.find((mark) => mark.type === 'link')?.attrs?.href : undefined;
      return typeof href === 'string' && parseNoteLink(href) && text !== href ? `${text} (${href})` : text;
    }
    if (n.type === 'hardBreak') return '\n';
    if (n.type === 'image') return `[image${n.attrs?.alt && n.attrs.alt !== 'image' ? `: ${n.attrs.alt}` : ''}]`;
    return (n.content ?? []).map(inline).join('');
  };

  const block = (n: JSONContent, indent: string, prefix = '') => {
    switch (n.type) {
      case 'paragraph':
      case 'heading': {
        const text = inline(n);
        text.split('\n').forEach((l, i) => {
          const line = indent + (i === 0 ? prefix : ' '.repeat(prefix.length)) + l;
          lines.push(l === '' ? line.trimEnd() : line); // keep the user's own whitespace
        });
        break;
      }
      case 'bulletList':
        (n.content ?? []).forEach((li) => item(li, indent, '- '));
        break;
      case 'orderedList': {
        const start = Number(n.attrs?.start ?? 1);
        (n.content ?? []).forEach((li, i) => item(li, indent, `${start + i}. `));
        break;
      }
      case 'taskList':
        (n.content ?? []).forEach((li) => item(li, indent, li.attrs?.checked ? '[x] ' : '[ ] '));
        break;
      case 'blockquote': {
        const start = lines.length;
        (n.content ?? []).forEach((c) => block(c, indent));
        for (let i = start; i < lines.length; i++) lines[i] = `${indent}> ${lines[i].slice(indent.length)}`;
        break;
      }
      case 'codeBlock':
        lines.push(...inline(n).split('\n').map((l) => indent + l));
        break;
      case 'horizontalRule':
        lines.push(`${indent}---`);
        break;
      case 'image':
        lines.push(indent + inline(n));
        break;
      case 'fileAttachment':
        lines.push(`${indent}[file: ${n.attrs?.name ?? 'file'}]`);
        break;
      case 'table':
        (n.content ?? []).forEach((row) =>
          lines.push(indent + (row.content ?? []).map((cell) => (cell.content ?? []).map(inline).join(' ')).join('\t')),
        );
        break;
      default:
        (n.content ?? []).forEach((c) => block(c, indent));
    }
  };

  const item = (li: JSONContent, indent: string, marker: string) => {
    const [first, ...rest] = li.content ?? [];
    if (first) block(first, indent, marker);
    else lines.push(indent + marker.trimEnd());
    rest.forEach((c) => block(c, indent + '    '));
  };

  (doc.content ?? []).forEach((c) => block(c, ''));
  return lines.join('\n');
}

/** Plain text -> rich document: one paragraph per line, with Scratch links preserved. */
export function textToDoc(text: string): JSONContent {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return {
    type: 'doc',
    content: lines.map((line) => {
      const content: JSONContent[] = [];
      let start = 0;
      for (const match of line.matchAll(noteLinkPattern())) {
        if (match.index > start) content.push({ type: 'text', text: line.slice(start, match.index) });
        content.push({ type: 'text', text: match[0], marks: [{ type: 'link', attrs: { href: match[0] } }] });
        start = match.index + match[0].length;
      }
      if (start < line.length) content.push({ type: 'text', text: line.slice(start) });
      return content.length ? { type: 'paragraph', content } : { type: 'paragraph' };
    }),
  };
}
