import Image from '@tiptap/extension-image';
import type { EditorView } from '@tiptap/pm/view';
import { isTauri } from '../lib/platform';
import { backend } from '../persist/backend';

// Images and files live in the library's attachment folder. Notes store a
// stable reference `att:<sha256>.<ext>`; for images it is mapped to a loadable
// URL only when rendered, so stored notes never contain machine-specific paths.

const ATT = /^att:([0-9a-f]{64}\.[a-z0-9]{1,10})$/;
const isWindows = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);
const BASE = isWindows ? 'http://att.localhost/' : 'att://localhost/';

export function toDisplayUrl(src: string | null | undefined): string | null {
  if (!src) return null;
  const m = ATT.exec(src);
  return m ? BASE + m[1] : src;
}

export function fromDisplayUrl(src: string | null): string | null {
  if (!src) return null;
  return src.startsWith(BASE) ? `att:${src.slice(BASE.length)}` : src;
}

/** Stored file name of an `att:` reference (or its display URL). */
export function attachmentFile(src: string | null | undefined): string | null {
  const m = ATT.exec(fromDisplayUrl(src ?? null) ?? '');
  return m ? m[1] : null;
}

/** Attachment file names referenced by a document (images and file cards). */
export function attachmentsIn(node: { type?: string; attrs?: Record<string, unknown>; content?: unknown[] } | null): string[] {
  const out = new Set<string>();
  const walk = (n: typeof node) => {
    if (!n) return;
    const src = n.attrs?.src;
    if ((n.type === 'image' || n.type === 'fileAttachment') && typeof src === 'string') {
      const m = ATT.exec(src);
      if (m) out.add(m[1]);
    }
    (n.content as (typeof node)[] | undefined)?.forEach(walk);
  };
  walk(node);
  return [...out];
}

export const ScratchImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      src: {
        default: null,
        parseHTML: (el: HTMLElement) => fromDisplayUrl(el.getAttribute('src')),
        renderHTML: (attrs: Record<string, unknown>) => ({ src: toDisplayUrl(attrs.src as string | null) }),
      },
    };
  },
});

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
};

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** Store an image file and return the `src` to put in the document. */
export async function storeImage(file: Blob): Promise<string> {
  if (!isTauri) return readAsDataUrl(file); // browser preview
  const bytes = new Uint8Array(await file.arrayBuffer());
  const name = await backend.saveAttachment(bytes, EXT[file.type] ?? 'png');
  return `att:${name}`;
}

const isImage = (f: File) => f.type in EXT;
export const droppedFiles = (list: FileList | null | undefined) => Array.from(list ?? []);

/** Insert images and file cards at the selection, or at a drop position. */
export async function insertFiles(view: EditorView, files: File[], pos?: number, onError?: (msg: string) => void) {
  for (const file of files) {
    try {
      let node;
      if (isImage(file)) {
        const src = await storeImage(file);
        node = view.state.schema.nodes.image.create({ src, alt: file.name || 'image' });
      } else {
        if (!isTauri) throw new Error('attaching files works in the desktop app');
        const ext = file.name.includes('.') ? file.name.split('.').pop()! : 'bin';
        const name = await backend.saveAttachment(new Uint8Array(await file.arrayBuffer()), ext);
        node = view.state.schema.nodes.fileAttachment.create({ src: `att:${name}`, name: file.name || name, size: file.size });
      }
      if (view.isDestroyed) return;
      const tr = pos !== undefined ? view.state.tr.insert(Math.min(pos, view.state.doc.content.size), node) : view.state.tr.replaceSelectionWith(node);
      view.dispatch(tr.scrollIntoView());
      if (pos !== undefined) pos += node.nodeSize;
    } catch (e) {
      onError?.(`“${file.name}” not added: ${String(e)}`);
    }
  }
}

/** Copy an image to the clipboard as PNG (the format every app accepts). */
export async function copyImage(src: string) {
  const blob = await (await fetch(src)).blob();
  let png = blob;
  if (blob.type !== 'image/png') {
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext('2d')!.drawImage(bmp, 0, 0);
    png = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/png'));
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}

/**
 * Pasted HTML: images that point at websites would be fetched every time the
 * note is shown (and are blocked by the app's security policy). Turn them into
 * links instead; copying the image itself still pastes the real picture.
 */
export function stripRemoteImages(html: string): string {
  if (!/<img/i.test(html)) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') ?? '';
    if (/^https?:/i.test(src) && !src.startsWith(BASE)) {
      const a = doc.createElement('a');
      a.href = src;
      a.textContent = img.alt ? `[image: ${img.alt}]` : '[image]';
      img.replaceWith(a);
    } else if (!/^(data:image\/|att:)/i.test(src) && !src.startsWith(BASE)) {
      img.remove();
    }
  });
  return doc.body.innerHTML;
}
