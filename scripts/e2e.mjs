// End-to-end check against the real desktop app over the WebView2 debug port.
// Run the app with:
//   SCRATCH_DATA_DIR=<temp dir>  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223
// then: node scripts/e2e.mjs create   (makes notes, then quits via the close button)
//       node scripts/e2e.mjs verify   (after relaunch: checks everything came back)
import { chromium } from 'playwright-core';

const phase = process.argv[2];
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
let page;
for (const p of browser.contexts()[0].pages())
  if ((await p.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(() => null)) === 'main') page = p;
page ??= browser.contexts()[0].pages()[0];
await page.waitForSelector('.app');
const fail = (msg) => {
  console.error(`FAIL: ${msg}`);
  process.exitCode = 1;
};
const ok = (msg) => console.log(`ok: ${msg}`);

// 1×1 magenta PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5/hPwAHAgL/0ZdkHgAAAABJRU5ErkJggg==';

if (phase === 'create') {
  await page.keyboard.press('Control+n');
  await page.waitForTimeout(300);
  await page.keyboard.type('Persistence check');
  await page.keyboard.press('Enter');
  await page.keyboard.type('second line');
  await page.keyboard.press('Enter');
  // Paste an image the way Snipping Tool does: image data on the clipboard.
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'shot.png', { type: 'image/png' }));
    const target = document.querySelector('.pane:not([hidden]) .ProseMirror');
    target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, PNG);
  await page.waitForTimeout(800);
  const img = await page.$eval('.pane:not([hidden]) .ProseMirror img', (el) => ({ src: el.getAttribute('src'), w: el.naturalWidth })).catch(() => null);
  if (!img) fail('pasted image not in editor');
  else if (!img.src.startsWith('http://att.localhost/') || img.w !== 1) fail(`image not served from attachments: ${JSON.stringify(img)}`);
  else ok(`image stored and served (${img.src.slice(0, 40)}…)`);

  // A second note with content, then closed: must survive in Recently closed.
  await page.keyboard.press('Control+Shift+n');
  await page.waitForTimeout(300);
  await page.keyboard.type('closed but kept');
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+w');
  await page.waitForTimeout(300);

  // Type and quit immediately: the close handler must flush the pending edit.
  await page.click('.pane:not([hidden]) .ProseMirror');
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' LAST');
  await page.click('.win-btn.close');
  ok('quit requested');
} else if (phase === 'verify') {
  await page.waitForTimeout(800);
  const tabs = await page.$$eval('.tab .tab-title', (els) => els.map((e) => e.textContent));
  if (!tabs.includes('Persistence check')) fail(`note missing after restart; tabs = ${JSON.stringify(tabs)}`);
  else ok('note restored as an open tab');
  const text = await page.$eval('.pane:not([hidden]) .ProseMirror', (el) => el.innerText).catch(() => '');
  if (!text.includes('second line')) fail('note text not restored');
  else ok('note text restored');
  if (!text.includes('LAST')) fail('edit typed right before quitting was lost');
  else ok('edit typed right before quitting was saved');
  const img = await page.$eval('.pane:not([hidden]) .ProseMirror img', (el) => el.naturalWidth).catch(() => 0);
  if (img !== 1) fail('image not restored');
  else ok('image restored');
  await page.keyboard.press('Control+Shift+t');
  await page.waitForTimeout(500);
  const reopened = await page.$eval('.pane:not([hidden]) .cm-content', (el) => el.innerText.trim()).catch(() => '');
  if (reopened !== 'closed but kept') fail(`recently closed note not reopened (got ${JSON.stringify(reopened)})`);
  else ok('closed note reopened with Ctrl+Shift+T');
  await page.click('.win-btn.close');
}
await browser.close().catch(() => {});
