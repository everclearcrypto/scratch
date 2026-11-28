// Scratch Web Clipper: right-click → Send to Scratch. Talks to the desktop app
// through native messaging (host "app.scratchpad.clipper", registered by Scratch).
// Works in Chromium browsers (Brave, Chrome, Edge) and Firefox.

const api = globalThis.browser ?? globalThis.chrome;
const HOST = 'app.scratchpad.clipper';
const MAX_IMAGES = 20;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

function createMenus() {
  api.contextMenus.removeAll(() => {
    api.contextMenus.create({ id: 'clip-selection', title: 'Send to Scratch', contexts: ['selection'] });
    api.contextMenus.create({ id: 'clip-image', title: 'Save image to Scratch', contexts: ['image'] });
    api.contextMenus.create({ id: 'clip-link', title: 'Send link to Scratch', contexts: ['link'] });
    api.contextMenus.create({ id: 'clip-page', title: 'Send page link to Scratch', contexts: ['page'] });
  });
}
api.runtime.onInstalled.addListener(createMenus);
api.runtime.onStartup?.addListener(createMenus);

// ---------- talking to Scratch ----------

async function send(message) {
  try {
    const reply = await api.runtime.sendNativeMessage(HOST, message);
    if (!reply || !reply.ok) throw new Error(reply?.error || 'Scratch did not answer');
    return reply;
  } catch (e) {
    const msg = String(e?.message || e);
    if (/not found|not registered|no such native application|specified native messaging host/i.test(msg))
      throw new Error('Scratch isn’t set up for this browser yet. Open Scratch (0.9 or newer) once, then try again.');
    throw new Error(msg);
  }
}

async function ping() {
  return send({ type: 'ping' });
}

async function flash(tabId, ok, error) {
  try {
    await api.action.setBadgeBackgroundColor({ color: ok ? '#22a06b' : '#d64545', tabId });
    await api.action.setBadgeText({ text: ok ? '✓' : '!', tabId });
    await api.action.setTitle({ title: ok ? 'Saved to Scratch' : `Scratch Web Clipper: ${error}`, tabId });
    await api.storage.local.set({ lastError: ok ? null : { error, at: Date.now() } });
    setTimeout(() => {
      api.action.setBadgeText({ text: '', tabId }).catch(() => {});
      api.action.setTitle({ title: 'Scratch Web Clipper', tabId }).catch(() => {});
    }, ok ? 2500 : 8000);
  } catch {
    /* tab closed */
  }
}

// ---------- reading the page ----------

/** Runs in the page: the selection as HTML with absolute links and image addresses. */
function grabSelection() {
  const sel = getSelection();
  if (!sel || sel.isCollapsed) return null;
  const box = document.createElement('div');
  for (let i = 0; i < sel.rangeCount; i++) box.appendChild(sel.getRangeAt(i).cloneContents());
  // A selection inside one list item / code block loses its parent; keep the meaning.
  const anc = sel.rangeCount ? sel.getRangeAt(0).commonAncestorContainer : null;
  const el = anc && (anc.nodeType === 1 ? anc : anc.parentElement);
  const pre = el && el.closest('pre');
  let html;
  const abs = (value) => {
    try {
      return new URL(value, document.baseURI).href;
    } catch {
      return '';
    }
  };
  box.querySelectorAll('a[href]').forEach((a) => a.setAttribute('href', abs(a.getAttribute("href"))));
  box.querySelectorAll('img').forEach((img) => {
    const lazy = img.getAttribute('data-src') || img.getAttribute('data-lazy-src');
    const src = img.getAttribute('src');
    const best = (src && !src.startsWith('data:image/gif') ? src : lazy) || lazy || src || '';
    img.setAttribute('src', best.startsWith('data:') ? best : abs(best));
    img.removeAttribute('srcset');
  });
  html = box.innerHTML;
  if (pre && !box.querySelector('pre')) html = `<pre><code>${box.textContent.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])}</code></pre>`;
  return { html, text: sel.toString(), title: document.title, url: location.href };
}

function pageInfo() {
  return { title: document.title, url: location.href };
}

async function inPage(tabId, func) {
  const [res] = await api.scripting.executeScript({ target: { tabId }, func });
  return res?.result ?? null;
}

// ---------- images ----------

function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Fetch an image the page shows (with the page's cookies) so Scratch keeps a copy. */
async function fetchImage(src) {
  try {
    if (src.startsWith('data:image/')) {
      const m = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/i.exec(src);
      return m ? { src, mime: m[1].toLowerCase(), data: m[2] } : null;
    }
    if (!/^https?:/i.test(src)) return null;
    const res = await fetch(src, { credentials: 'include' });
    if (!res.ok) return null;
    const mime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!mime.startsWith('image/') || mime === 'image/svg+xml') return null;
    const buf = await res.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > MAX_IMAGE_BYTES) return null;
    return { src, mime, data: toBase64(buf) };
  } catch {
    return null; // becomes a link to the original in the note
  }
}

async function fetchImages(srcs) {
  const unique = [...new Set(srcs.filter(Boolean))].slice(0, MAX_IMAGES);
  return (await Promise.all(unique.map(fetchImage))).filter(Boolean);
}

const imgSrcs = (html) => [...html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)].map((m) => m[1].replace(/&amp;/g, '&'));

// ---------- clipping ----------

async function clip(kind, tab, info = {}) {
  const tabId = tab?.id;
  try {
    let clipData;
    if (kind === 'selection') {
      const sel = tabId != null ? await inPage(tabId, grabSelection).catch(() => null) : null;
      const text = sel?.text || info.selectionText || '';
      if (!sel && !text) throw new Error('Select some text first.');
      clipData = { kind, url: sel?.url || tab.url, title: sel?.title || tab.title, html: sel?.html || '', text, images: await fetchImages(imgSrcs(sel?.html || '')) };
    } else if (kind === 'image') {
      clipData = { kind, url: info.pageUrl || tab.url, title: tab.title, imageUrl: info.srcUrl, images: await fetchImages([info.srcUrl]) };
    } else if (kind === 'link') {
      clipData = { kind, url: info.linkUrl, title: info.linkText || info.selectionText || '' };
    } else {
      const page = tabId != null ? await inPage(tabId, pageInfo).catch(() => null) : null;
      clipData = { kind: 'link', url: page?.url || tab.url, title: page?.title || tab.title };
    }
    clipData.clippedAt = Date.now();
    if (info.append === true) clipData.append = true;
    await send({ type: 'clip', clip: clipData });
    await flash(tabId, true);
    return { ok: true };
  } catch (e) {
    const error = String(e?.message || e);
    await flash(tabId, false, error);
    return { ok: false, error };
  }
}

api.contextMenus.onClicked.addListener((info, tab) => {
  const kind = { 'clip-selection': 'selection', 'clip-image': 'image', 'clip-link': 'link', 'clip-page': 'page' }[info.menuItemId];
  if (kind) clip(kind, tab, info);
});

api.commands?.onCommand.addListener(async (command, tab) => {
  if (command !== 'clip-selection') return;
  const [active] = tab ? [tab] : await api.tabs.query({ active: true, currentWindow: true });
  if (active) clip('selection', active);
});

// The popup asks the background to do the work (it closes as soon as focus moves).
api.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type === 'ping') ping().then((r) => reply({ ok: true, version: r.version }), (e) => reply({ ok: false, error: String(e.message || e) }));
  else if (msg?.type === 'clip-append') clip(msg.kind, msg.tab, { append: true }).then(reply);
  else if (msg?.type === 'clip') clip(msg.kind, msg.tab, { append: msg.append === true }).then(reply);
  else return false;
  return true; // reply asynchronously
});
