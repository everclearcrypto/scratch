// Web clips (from browser-extension/) -> note title and HTML. Pure functions so
// they can be tested; persist/clips.ts stores images and creates the notes.

export interface ClipImage {
  src: string;
  mime: string;
  /** base64 bytes, fetched by the extension (it can see the page's images). */
  data: string;
}

export interface Clip {
  kind: 'selection' | 'image' | 'link';
  url: string;
  title?: string;
  html?: string;
  text?: string;
  imageUrl?: string;
  images?: ClipImage[];
  clippedAt?: number;
  append?: boolean;
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Tab title: the page's title (or site), so you can tell clips apart. */
export function clipTitle(clip: Clip): string {
  const page = (clip.title ?? '').replace(/\s+/g, ' ').trim();
  const site = host(clip.url);
  const base = clip.kind === 'image' ? `Image from ${page || site || 'the web'}` : page || site || 'Web clip';
  return base.length > 100 ? `${base.slice(0, 99).trimEnd()}…` : base;
}

const DROP = 'script,style,link,meta,iframe,frame,object,embed,form,input,button,select,textarea,noscript,template,svg,canvas,video,audio';
const safeHref = (h: string) => /^(https?:|mailto:)/i.test(h.trim());

/**
 * Clean clipped HTML. Parsed inertly (DOMParser), then: unsafe elements and all
 * event/style attributes removed; links kept only for web/email; images either
 * replaced by the stored copy (`images` maps page src -> `att:` src) or turned
 * into a link to the original.
 */
export function cleanClipHtml(html: string, images: Map<string, string>): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll(DROP).forEach((el) => el.remove());
  doc.body.querySelectorAll('*').forEach((el) => {
    for (const a of Array.from(el.attributes)) {
      const n = a.name.toLowerCase();
      if (n.startsWith('on') || n === 'style' || n === 'class' || n === 'id' || n === 'srcset') el.removeAttribute(a.name);
    }
    if (el.tagName === 'A') {
      const href = el.getAttribute('href') ?? '';
      if (!safeHref(href)) el.removeAttribute('href');
    }
  });
  doc.body.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') ?? '';
    const stored = images.get(src);
    if (stored) {
      img.setAttribute('src', stored);
    } else if (/^https?:/i.test(src)) {
      const a = doc.createElement('a');
      a.href = src;
      a.textContent = img.alt ? `[image: ${img.alt}]` : '[image]';
      img.replaceWith(a);
    } else {
      img.remove();
    }
  });
  return doc.body.innerHTML;
}

/** The whole note: the clipped content, then a source line (link + when). */
export function clipHtml(clip: Clip, images: Map<string, string>, when: string): string {
  const title = (clip.title ?? '').trim() || host(clip.url) || clip.url;
  const source = `<p><em>Clipped from <a href="${escapeHtml(clip.url)}">${escapeHtml(title)}</a> · ${escapeHtml(when)}</em></p>`;
  let body = '';
  if (clip.kind === 'selection') {
    body = clip.html?.trim()
      ? cleanClipHtml(clip.html, images)
      : (clip.text ?? '')
          .split(/\r?\n/)
          .map((l) => `<p>${escapeHtml(l)}</p>`)
          .join('');
  } else if (clip.kind === 'image') {
    const stored = clip.imageUrl ? images.get(clip.imageUrl) : undefined;
    body = stored
      ? `<p><img src="${escapeHtml(stored)}"></p>`
      : clip.imageUrl && /^https?:/i.test(clip.imageUrl)
        ? `<p><a href="${escapeHtml(clip.imageUrl)}">[image]</a></p>`
        : '';
  } else {
    return `<p><a href="${escapeHtml(clip.url)}">${escapeHtml(title)}</a></p><p><em>${escapeHtml(host(clip.url))} · saved ${escapeHtml(when)}</em></p>`;
  }
  return `${body}<p></p>${source}`;
}
