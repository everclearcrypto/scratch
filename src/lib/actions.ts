import { useStore } from '../state/store';
import { useSettings } from '../state/settings';
import { backend } from '../persist/backend';
import { ensureLoaded } from '../persist/boot';
import { flushAll } from '../persist/autosave';
import { flushEditors } from '../editor/editorRegistry';
import { toDisplayUrl } from '../editor/images';
import { useUi } from '../components/uiStore';
import { isTauri } from './platform';
import { buildExport, draftFromText, markdownToDoc } from './exporters';
import { docToText, textToDoc } from './convert';
import { hasImage } from './notes';
import { openNoteLink } from './noteLinks';
import { NOTE_LINK_SCHEME } from './noteLinkSyntax';

const toast = (text: string, tone?: 'error') => useStore.getState().showToast(text, tone);
const desktopOnly = (what: string) => toast(`${what} works in the desktop app`);

/** Save a standalone copy of a note as .txt / .md / .html. The note stays in Scratch. */
export async function saveCopy(id: string | null) {
  if (!id) return;
  if (!isTauri) return desktopOnly('Saving files');
  try {
    flushEditors();
    await ensureLoaded(id);
    const note = useStore.getState().notes[id];
    if (!note) return;
    const path = await backend.exportNote(buildExport(note));
    if (path) toast(`Saved a copy to ${path}`);
  } catch (e) {
    toast(`Couldn't save the file: ${String(e)}`, 'error');
  }
}

/** Open .txt / .md files as new notes (copies; the files are not linked). */
export async function openFiles() {
  if (!isTauri) return desktopOnly('Opening files');
  try {
    const files = await backend.openTextFiles();
    if (!files.length) return;
    const fmt = useSettings.getState().defaultFormat;
    const drafts = files.map((f) => draftFromText(f.name, f.text, f.ext === 'md' || f.ext === 'markdown' ? 'rich' : fmt, f.ext));
    useUi.getState().setView(null);
    useStore.getState().addNotes(drafts);
    toast(files.length === 1 ? `Opened “${files[0].name}”` : `Opened ${files.length} files`);
  } catch (e) {
    toast(`Couldn't open files: ${String(e)}`, 'error');
  }
}

export async function openLink(href: string) {
  if (!href) return;
  if (href.toLowerCase().startsWith(`${NOTE_LINK_SCHEME}:`)) return openNoteLink(href);
  if (!isTauri) return void window.open(href, '_blank', 'noopener');
  await import('@tauri-apps/api/core')
    .then((c) => c.invoke('open_url', { url: href }))
    .catch((e) => toast(String(e), 'error'));
}

export async function openAttachment(file: string, name: string) {
  if (!isTauri) return desktopOnly('Opening attachments');
  await backend.openAttachment(file, name).catch((e) => toast(String(e), 'error'));
}

export async function saveAttachmentAs(file: string, name: string) {
  if (!isTauri) return desktopOnly('Saving attachments');
  const path = await backend.saveAttachmentAs(file, name).catch((e) => {
    toast(String(e), 'error');
    return null;
  });
  if (path) toast(`Saved to ${path}`);
}

/** True when converting this rich note to plain text would drop something. */
export function conversionLoses(id: string): boolean {
  const n = useStore.getState().notes[id];
  if (!n || n.format !== 'rich' || !n.rich) return false;
  const json = JSON.stringify(n.rich);
  return hasImage(n.rich) || /"type":"(heading|table|fileAttachment|codeBlock|blockquote)"|"marks"/.test(json);
}

/**
 * Switch a note between rich and plain text. The current version is saved to
 * version history first, so nothing is ever lost.
 */
export async function convertNote(id: string, to: 'rich' | 'plain', opts: { markdown?: boolean } = {}) {
  const s = useStore.getState();
  await ensureLoaded(id);
  const n = useStore.getState().notes[id];
  if (!n || n.format === to) return;
  if (isTauri) {
    await flushAll();
    await backend.snapshotNote(id, 'before-convert').catch(() => null);
  }
  if (to === 'plain') {
    const text = docToText(n.rich, true);
    s.replaceContent(id, 'plain', text, text);
  } else {
    const doc = opts.markdown ? markdownToDoc(n.plain) : textToDoc(n.plain);
    s.replaceContent(id, 'rich', JSON.stringify(doc), docToText(doc));
  }
  toast(`Now ${to === 'plain' ? 'plain' : 'rich'} text · the previous version is in Version history`);
}

/** Ask first when converting would drop formatting, images or attachments. */
export function requestConvert(id: string, to: 'rich' | 'plain') {
  if (to === 'plain' && conversionLoses(id)) {
    useUi.getState().ask({
      title: 'Convert to plain text?',
      body: 'Formatting, images and attachments will be removed from this note. The current version is saved in Version history, so you can get it back any time.',
      confirmLabel: 'Convert to plain text',
      onConfirm: () => void convertNote(id, 'plain'),
    });
  } else if (to === 'rich' && useStore.getState().notes[id]?.syntax === 'markdown') {
    useUi.getState().ask({
      title: 'Convert to rich text',
      body: 'This note is set to Markdown. Turn the Markdown into real formatting (headings, lists, bold…), or keep the text exactly as written?',
      confirmLabel: 'Use the Markdown formatting',
      cancelLabel: 'Keep text as written',
      onConfirm: () => void convertNote(id, 'rich', { markdown: true }),
      onCancel: () => void convertNote(id, 'rich'),
    });
  } else void convertNote(id, to);
}

async function imagesAsDataUrls(html: string): Promise<string> {
  const urls = [...new Set([...html.matchAll(/src="(att:[^"]+)"/g)].map((m) => m[1]))];
  for (const att of urls) {
    try {
      const blob = await (await fetch(toDisplayUrl(att)!)).blob();
      const data = await new Promise<string>((res) => {
        const r = new FileReader();
        r.onload = () => res(r.result as string);
        r.readAsDataURL(blob);
      });
      html = html.split(`src="${att}"`).join(`src="${data}"`);
    } catch {
      /* leave the reference; the text still copies */
    }
  }
  return html;
}

/** Copy a whole note: with formatting (HTML + text), as Markdown, or as plain text. */
export async function copyNoteAs(id: string, kind: 'formatted' | 'markdown' | 'plain') {
  flushEditors();
  await ensureLoaded(id);
  const n = useStore.getState().notes[id];
  if (!n) return;
  const out = buildExport(n);
  try {
    if (kind === 'plain') await navigator.clipboard.writeText(out.txt);
    else if (kind === 'markdown') await navigator.clipboard.writeText(out.md);
    else {
      const body = /<body>\n([\s\S]*)\n<\/body>/.exec(out.html)?.[1] ?? out.html;
      const html = await imagesAsDataUrls(body);
      await navigator.clipboard.write([
        new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([out.txt], { type: 'text/plain' }) }),
      ]);
    }
    toast(kind === 'markdown' ? 'Copied as Markdown' : kind === 'plain' ? 'Copied as plain text' : 'Copied with formatting');
  } catch (e) {
    toast(`Couldn't copy: ${String(e)}`, 'error');
  }
}

/** Attach files picked with the system dialog to the active rich note. */
export async function attachFiles() {
  if (!isTauri) return desktopOnly('Attaching files');
  const id = useStore.getState().activeId;
  const { useEditors } = await import('../editor/editorRegistry');
  const editor = id ? useEditors.getState().map[id] : undefined;
  if (!editor) return;
  const files = await backend.pickAttachments().catch((e) => {
    toast(String(e), 'error');
    return [];
  });
  for (const f of files) {
    const isImg = /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(f.file);
    editor
      .chain()
      .focus()
      .insertContent(isImg ? { type: 'image', attrs: { src: `att:${f.file}`, alt: f.name } } : { type: 'fileAttachment', attrs: { src: `att:${f.file}`, name: f.name, size: f.size } })
      .run();
  }
}
