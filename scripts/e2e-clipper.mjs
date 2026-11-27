// Web clipper end to end, without a browser: talks to scratch.exe exactly as a
// browser does (native messaging over stdin/stdout, optionally through
// `cmd /d /s /c` like Chromium on Windows), then checks the running app (debug
// port 9223) turned the clip into a tab. Use throwaway data (SCRATCH_DATA_DIR).
//   node scripts/e2e-clipper.mjs send <exe> <title> [cmd]   send a ping and a clip
//   node scripts/e2e-clipper.mjs check <title>              verify the note and queue
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const [phase, a1, a2, a3] = process.argv.slice(2);
const ORIGIN = 'chrome-extension://jkknammnfeofbbendodfpmaphgckhnde/';
let failed = 0;
const check = (cond, msg) => {
  console.log(`${cond ? 'ok' : 'FAIL'}: ${msg}`);
  if (!cond) failed++;
};
// 1×1 red PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

function host(exe, messages, viaCmd) {
  return new Promise((resolve, reject) => {
    const child = viaCmd
      ? spawn('cmd.exe', ['/d', '/s', '/c', `""${exe}" ${ORIGIN}"`], { windowsVerbatimArguments: true })
      : spawn(exe, [ORIGIN]);
    const chunks = [];
    child.stdout.on('data', (d) => chunks.push(d));
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('host timed out'));
    }, 20000);
    child.on('close', (code) => {
      clearTimeout(timer);
      const buf = Buffer.concat(chunks);
      const replies = [];
      for (let i = 0; i + 4 <= buf.length; ) {
        const n = buf.readUInt32LE(i);
        replies.push(JSON.parse(buf.subarray(i + 4, i + 4 + n).toString('utf8')));
        i += 4 + n;
      }
      resolve({ code, replies });
    });
    for (const m of messages) {
      const body = Buffer.from(JSON.stringify(m), 'utf8');
      const len = Buffer.alloc(4);
      len.writeUInt32LE(body.length);
      child.stdin.write(Buffer.concat([len, body]));
    }
    child.stdin.end();
  });
}

if (phase === 'send') {
  const [exe, title, how] = [a1, a2, a3];
  const clip = {
    kind: 'selection',
    url: 'https://example.com/recipes/lemon-chicken',
    title,
    html: '<h2>Ingredients</h2><ul><li>2 lemons</li><li>Garlic</li></ul><p>Bake <b>40 min</b>.</p><img src="https://cdn.example.com/dish.png" alt="Dish"><script>alert(1)</script>',
    text: 'Ingredients 2 lemons Garlic Bake 40 min.',
    images: [{ src: 'https://cdn.example.com/dish.png', mime: 'image/png', data: PNG }],
    clippedAt: Date.now(),
  };
  const t0 = Date.now();
  const { code, replies } = await host(exe, [{ type: 'ping' }, { type: 'clip', clip }], how === 'cmd');
  check(code === 0, `host exited cleanly (${code}) in ${Date.now() - t0} ms${how === 'cmd' ? ' via cmd' : ''}`);
  check(replies[0]?.ok && /^\d+\.\d+\.\d+$/.test(replies[0].version), `ping answered (${JSON.stringify(replies[0])})`);
  check(replies[1]?.ok === true, `clip accepted (${JSON.stringify(replies[1])})`);
  const bad = await host(exe, [{ type: 'clip', clip: { kind: 'selection', url: 'javascript:alert(1)' } }], false);
  check(bad.replies[0]?.ok === false, 'a clip without a web address is refused');
} else if (phase === 'prep') {
  // Open a note first, so the check can see the clip didn't take its place.
  const { chromium } = await import('playwright-core');
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
  const pages = browser.contexts()[0].pages();
  let main;
  for (const p of pages) if ((await p.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(() => null)) === 'main') main = p;
  await main.waitForSelector('.app');
  await main.keyboard.press('Control+n');
  await main.waitForTimeout(200);
  await main.keyboard.type('My open note');
  await main.waitForTimeout(800);
  check((await main.$eval('.tab.active .tab-title', (e) => e.textContent)) === 'My open note', 'a note is open and active');
  await browser.close().catch(() => {});
} else if (phase === 'check') {
  const title = a1;
  const { chromium } = await import('playwright-core');
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
  let main;
  for (let i = 0; i < 40 && !main; i++) {
    for (const p of browser.contexts()[0].pages())
      if ((await p.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(() => null)) === 'main') main = p;
    if (!main) await new Promise((r) => setTimeout(r, 250));
  }
  await main.waitForSelector('.app');
  let tab = null;
  for (let i = 0; i < 40 && !tab; i++) {
    tab = await main.$(`.tab:has(.tab-title:text-is("${title}"))`);
    if (!tab) await main.waitForTimeout(250);
  }
  check(!!tab, `clip opened as a tab named after the page ("${title}")`);
  const activeTitle = await main.$eval('.tab.active .tab-title', (e) => e.textContent).catch(() => '');
  check(activeTitle !== title || (await main.$$('.tab')).length === 1, `it didn't take focus from the open note (active: "${activeTitle}")`);
  await tab?.click();
  await main.waitForTimeout(500);
  const text = await main.$eval('.pane:not([hidden]) .ProseMirror', (e) => e.innerText).catch(() => '');
  check(text.includes('Ingredients') && text.includes('2 lemons') && text.includes('40 min'), 'formatting and text kept');
  check(/Clipped from .*·/.test(text), 'source line with the date at the bottom');
  const imgs = await main.$$eval('.pane:not([hidden]) .ProseMirror img', (l) => l.map((i) => i.getAttribute('src')));
  check(imgs.length === 1 && /att\.localhost|^att:/.test(imgs[0]), `image stored in Scratch (${imgs[0]})`);
  const link = await main.$eval('.pane:not([hidden]) .ProseMirror a[href*="example.com/recipes"]', (a) => a.getAttribute('href')).catch(() => null);
  check(!!link, 'links back to the page');
  const html = await main.$eval('.pane:not([hidden]) .ProseMirror', (e) => e.innerHTML);
  check(!/script|alert/i.test(html), 'nothing active came through');
  await main.waitForTimeout(1500);
  const dir = join(process.env.SCRATCH_DATA_DIR, 'clips');
  const left = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  check(left.length === 0, `queue emptied after saving (${left.length} left)`);
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('quit_app'));
  await browser.close().catch(() => {});
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
