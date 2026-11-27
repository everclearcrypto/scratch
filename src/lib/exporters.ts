import { Editor, type JSONContent } from '@tiptap/core';
import { Markdown } from '@tiptap/markdown';
import { richExtensions } from '../editor/extensions';
import { attachmentsIn, fromDisplayUrl } from '../editor/images';
import type { Note, NoteDraft } from '../types';
import { displayTitle } from './notes';
import { docToText, textToDoc } from './convert';
import type { ExportPayload } from '../persist/backend';

// Format conversion via a headless (never shown) editor that shares the live
// editor's schema, so exports and imports understand exactly the same content.

function headless(content: JSONContent | string, contentType?: 'markdown') {
  return new Editor({
    extensions: [...richExtensions(() => {}), Markdown],
    content,
    ...(contentType ? { contentType } : {}),
  });
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function htmlDocument(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  body { max-width: 760px; margin: 48px auto; padding: 0 24px; font: 16px/1.6 'Segoe UI', system-ui, sans-serif; color: #1c1d2b; background: #fff; }
  h1, h2, h3 { line-height: 1.25; margin: 1.2em 0 .4em; }
  p { margin: 0; }
  img { max-width: 100%; height: auto; border-radius: 8px; margin: .4em 0; }
  pre { background: #f4f5fa; padding: 12px 14px; border-radius: 8px; overflow-x: auto; }
  code { font-family: 'Cascadia Code', Consolas, monospace; font-size: .9em; }
  blockquote { margin: .5em 0; padding-left: 1em; border-left: 3px solid #a47dff; color: #555; }
  ul[data-type="taskList"] { list-style: none; padding-left: .2em; }
  ul[data-type="taskList"] li { display: flex; gap: .5em; }
  ul[data-type="taskList"] li > label { flex: none; }
  table { border-collapse: collapse; margin: .6em 0; }
  td, th { border: 1px solid #d5d7e3; padding: 4px 8px; vertical-align: top; }
  hr { border: 0; border-top: 1px solid #ddd; margin: 1.2em 0; }
  mark { border-radius: 3px; }
</style>
</head>
<body>
${body}
</body>
</html>
`;
}

/** Everything the Save-a-copy dialog needs, for all three formats. */
export function buildExport(note: Note): ExportPayload {
  const title = displayTitle(note);
  if (note.format === 'plain' || !note.rich) {
    return {
      suggestedName: title,
      defaultExt: 'txt',
      txt: note.plain,
      md: note.plain,
      html: htmlDocument(title, `<pre style="white-space:pre-wrap">${escapeHtml(note.plain)}</pre>`),
      attachments: [],
    };
  }
  const ed = headless(note.rich);
  try {
    const md = ed.getMarkdown();
    // Rendered image URLs -> att: tokens, which the backend resolves per format.
    const body = ed.getHTML().replace(/src="([^"]+)"/g, (_m, src: string) => `src="${fromDisplayUrl(src) ?? src}"`);
    const attachments = attachmentsIn(note.rich);
    const rich = attachments.length > 0 || /"type":"(heading|table|codeBlock)"/.test(JSON.stringify(note.rich));
    return {
      suggestedName: title,
      defaultExt: rich ? 'md' : 'txt',
      txt: docToText(note.rich),
      md,
      html: htmlDocument(title, body),
      attachments,
    };
  } finally {
    ed.destroy();
  }
}

/** HTML -> rich document (web clips). Parsed inertly; anything the editor
 *  doesn't support (scripts, styles, forms…) is simply dropped by the schema. */
export function htmlToDoc(html: string): JSONContent {
  const ed = headless(html);
  try {
    return ed.getJSON();
  } finally {
    ed.destroy();
  }
}

/** Markdown -> rich document. */
export function markdownToDoc(md: string): JSONContent {
  const ed = headless(md, 'markdown');
  try {
    return ed.getJSON();
  } finally {
    ed.destroy();
  }
}

/** Note text for a document produced by import (used for titles and search). */
export function draftFromText(title: string | null, text: string, format: 'rich' | 'plain', ext = ''): NoteDraft {
  if (format === 'plain') return { title, format, rich: null, plain: text };
  const rich = ext === 'md' || ext === 'markdown' ? markdownToDoc(text) : textToDoc(text);
  return { title, format, rich, plain: docToText(rich) };
}
