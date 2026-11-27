import Image from '@tiptap/extension-image';
import type { EditorView } from '@tiptap/pm/view';
import { isTauri } from '../lib/platform';
import { backend } from '../persist/backend';

// Images live in the library's attachment folder. Notes store a stable
// reference `att:<sha256>.<ext>`; it is mapped to a loadable URL only when
// rendered, so stored notes never contain machine-specific paths.

const ATT = /^att:([0-9a-f]{64}\.[a-z0-9]{1,5})$/;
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

/** Attachment file names referenced by a document. */
export function attachmentsIn(node: { type?: string; attrs?: Record<string, unknown>; content?: unknown[] } | null): string[] {
  const out = new Set<string>();
  const walk = (n: typeof node) => {
    if (!n) return;
    const src = n.attrs?.src;
    if (n.type === 'image' && typeof src === 'string') {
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

export const imageFiles = (list: FileList | null | undefined) =>
  Array.from(list ?? []).filter((f) => f.type.startsWith('image/'));

/** Insert images at the selection, or at a drop position. */
export async function insertImages(view: EditorView, files: File[], pos?: number, onError?: (msg: string) => void) {
  for (const file of files) {
    try {
      const src = await storeImage(file);
      if (view.isDestroyed) return;
      const node = view.state.schema.nodes.image.create({ src, alt: file.name || 'image' });
      const tr = pos !== undefined ? view.state.tr.insert(pos, node) : view.state.tr.replaceSelectionWith(node);
      view.dispatch(tr.scrollIntoView());
    } catch (e) {
      onError?.(`Image not added: ${String(e)}`);
    }
  }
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
