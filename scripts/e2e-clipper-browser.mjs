// The real thing: headless Edge (own temporary profile, no window) loads the
// unpacked extension, clips a selection and an image from a local test page, and
// Scratch (started hidden by the clip, throwaway data) gets them.
// Needs: the native-messaging host registered for Edge (scripts/e2e-clipper-browser.ps1 does it),
// SCRATCH_DATA_DIR and WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS set.
// For popup protocol checks without a host registration, pass append or stale.
//   node scripts/e2e-clipper-browser.mjs <extensionDir> <profileDir> [append|stale]
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdirSync } from 'node:fs';

const [extDir, profile, popupMode] = process.argv.slice(2);
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ID = 'jkknammnfeofbbendodfpmaphgckhnde';
let failed = 0;
const check = (cond, msg) => {
  console.log(`${cond ? 'ok' : 'FAIL'}: ${msg}`);
  if (!cond) failed++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

const server = http
  .createServer((req, res) => {
    if (req.url.startsWith('/dish.png')) return res.writeHead(200, { 'Content-Type': 'image/png' }).end(PNG);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html><title>Lemon chicken | Test Kitchen</title>
<body><nav>Menu stuff</nav><article id="clip"><h2>Ingredients</h2><ul><li>2 lemons</li><li>Garlic</li></ul>
<p>Bake <b>40 min</b>. From <a href="https://example.com/recipes/lemon-chicken">the original</a>.</p><img src="/dish.png" alt="Dish" onerror="alert(1)"></article></body>`);
  })
  .listen(8766, '127.0.0.1');

mkdirSync(profile, { recursive: true });
const edge = spawn(EDGE, ['--headless=new', '--remote-debugging-port=9333', '--enable-unsafe-extension-debugging', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });

let ws;
try {
  let version;
  for (let i = 0; i < 60 && !version; i++) {
    version = await fetch('http://127.0.0.1:9333/json/version').then((r) => r.json()).catch(() => null);
    if (!version) await sleep(250);
  }
  ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0;
  const waiting = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) {
      waiting.get(m.id)(m);
      waiting.delete(m.id);
    }
  });
  const cdp = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      waiting.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  const evaluate = async (sessionId, expression) => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };

  const { id } = await cdp('Extensions.loadUnpacked', { path: extDir });
  check(id === ID, `extension loaded with its fixed id (${id})`);

  const { targetId } = await cdp('Target.createTarget', { url: 'http://127.0.0.1:8766/page.html' });
  const { sessionId: page } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  await sleep(1000);
  await evaluate(page, `(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('clip')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return s.toString().length; })()`);

  let worker;
  for (let i = 0; i < 40 && !worker; i++) {
    const { targetInfos } = await cdp('Target.getTargets');
    worker = targetInfos.find((t) => t.type === 'service_worker' && t.url.startsWith(`chrome-extension://${ID}/`));
    if (!worker) await sleep(250);
  }
  check(!!worker, 'extension background is running');
  const { sessionId: bg } = await cdp('Target.attachToTarget', { targetId: worker.targetId, flatten: true });
  if (popupMode) {
    await evaluate(bg, `(async () => {
      globalThis.sentClips = [];
      send = async (message) => {
        if (message.type === 'clip') globalThis.sentClips.push(message.clip);
        return { ok: true, version: '0.13.1' };
      };
    })()`);
    const { targetId: popupId } = await cdp('Target.createTarget', { url: `chrome-extension://${ID}/popup.html` });
    const { sessionId: popup } = await cdp('Target.attachToTarget', { targetId: popupId, flatten: true });
    for (let i = 0; i < 40; i++) {
      const ready = await evaluate(popup, 'location.pathname === "/popup.html" && !!globalThis.chrome?.tabs?.query').catch(() => false);
      if (ready) break;
      if (i === 39) throw new Error('Extension popup did not load');
      await sleep(100);
    }
    await evaluate(popup, `(async () => {
      if (document.readyState === 'loading') await new Promise((resolve) => addEventListener('DOMContentLoaded', resolve, { once: true }));
      // The popup is its own tab in headless Edge. Give it fixture metadata;
      // the ordinary clipper test exercises script injection in the source tab.
      chrome.tabs.query = async () => [{ url: 'http://127.0.0.1:8766/page.html', title: 'Lemon chicken | Test Kitchen' }];
      window.close = () => {};
      document.getElementById('append-to-note').click();
      document.getElementById('send-page').click();
    })()`);
    const feedback = await evaluate(popup, `(async () => {
      const result = document.getElementById('result');
      for (let i = 0; result.hidden && i < 100; i++) await new Promise((resolve) => setTimeout(resolve, 100));
      return result.textContent;
    })()`);
    const clips = await evaluate(bg, 'globalThis.sentClips');
    if (popupMode === 'stale') {
      check(feedback.includes('Reload Scratch Web Clipper'), 'stale background gets a reload instruction');
      check(clips.length === 0, 'stale background sends no regular clip when append was requested');
    } else {
      check(feedback.includes('Choose the destination note in Scratch'), 'popup directs the user to the destination picker');
      check(clips.length === 1 && clips[0].append === true && clips[0].title === 'Lemon chicken | Test Kitchen', 'append reaches the browser transport with the selected page');
    }
  } else {
    const ping = await evaluate(bg, `ping().then((r) => r, (e) => ({ error: String(e.message) }))`);
    check(ping?.ok === true, `extension reaches Scratch (${JSON.stringify(ping)})`);
    const tab = `(await chrome.tabs.query({ url: 'http://127.0.0.1:8766/*' }))[0]`;
    const img = await evaluate(bg, `(async () => clip('image', ${tab}, { srcUrl: 'http://127.0.0.1:8766/dish.png', pageUrl: 'http://127.0.0.1:8766/page.html' }))()`);
    check(img?.ok === true, `image clip sent (${JSON.stringify(img)})`);
    const sel = await evaluate(bg, `(async () => clip('selection', ${tab}))()`);
    check(sel?.ok === true, `selection clip sent (${JSON.stringify(sel)})`);
  }
} catch (e) {
  check(false, String(e.message || e));
} finally {
  ws?.close();
  edge.kill();
  server.close();
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
