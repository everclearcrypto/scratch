import type { JSONContent } from '@tiptap/react';
import { formatDate, formatTime, type DateFormat, type TimeFormat } from './time';

/** Replace {{date}}, {{time}} and {{weekday}} in template text. */
export function fillText(text: string, d: Date, df: DateFormat, tf: TimeFormat): string {
  return text
    .replace(/\{\{\s*date\s*\}\}/gi, formatDate(d, df))
    .replace(/\{\{\s*time\s*\}\}/gi, formatTime(d, tf))
    .replace(/\{\{\s*weekday\s*\}\}/gi, d.toLocaleDateString('en-US', { weekday: 'long' }));
}

/** Same, through every text node of a rich document (returns a new document). */
export function fillDoc(doc: JSONContent, d: Date, df: DateFormat, tf: TimeFormat): JSONContent {
  const walk = (n: JSONContent): JSONContent => ({
    ...n,
    ...(n.text !== undefined ? { text: fillText(n.text, d, df, tf) } : {}),
    ...(n.content ? { content: n.content.map(walk) } : {}),
  });
  return walk(doc);
}
