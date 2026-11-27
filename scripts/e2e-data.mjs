// Phase 4 checks against the real app (throwaway data dir): backup, restore,
// cleanup report, export path safety. Usage: node scripts/e2e-data.mjs <exportDir>
import { chromium } from 'playwright-core';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const exportDir = process.argv[2];
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
let page = browser.contexts()[0].pages()[0];
await page.waitForSelector('.app');
page.setDefaultTimeout(8000);
let failed = 0;
const check = (cond, msg) => {
  console.log(`${cond ? 'ok' : 'FAIL'}: ${msg}`);
  if (!cond) failed++;
};
const wait = (ms) => page.waitForTimeout(ms);
const invoke = (cmd, args) => page.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a).catch((e) => ({ error: String(e) })), [cmd, args]);
const tabTitles = () => page.$$eval('.tab .tab-title', (els) => els.map((e) => e.textContent));
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5/hPwAHAgL/0ZdkHgAAAABJRU5ErkJggg==';

// Two notes: one tagged library note with an image, one scratchpad.
await page.keyboard.press('Control+n');
await wait(300);
await page.keyboard.type('Before backup');
await page.keyboard.press('Enter');
await page.evaluate((b64) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const dt = new DataTransfer();
  dt.items.add(new File([bytes], 'a.png', { type: 'image/png' }));
  document.querySelector('.pane:not([hidden]) .ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
}, PNG);
await wait(600);
await page.keyboard.press('Control+s');
await page.click('.tag-input');
await page.keyboard.type('Kept');
await page.keyboard.press('Enter');
await page.click('.modal button:has-text("Save to Library")');
await page.keyboard.press('Control+n');
await wait(200);
await page.keyboard.type('Second note');
await wait(900);

// Back up from Settings → Data
await page.keyboard.press('Control+,');
await page.click('.drawer-tabs button:has-text("Data")');
await page.click('button:has-text("Back up now")');
await page.waitForSelector('.backup-row', { timeout: 15000 });
check((await page.$$('.backup-row')).length === 1, 'manual backup listed');
const backups = await invoke('list_backups', { dir: null });
const manual = backups.find((b) => b.kind === 'manual');
const manifest = await invoke('inspect_backup', { path: manual.path });
check(manifest.notes === 2 && manifest.attachments === 1, `backup verified: ${manifest.notes} notes, ${manifest.attachments} attachment`);
await page.click('.drawer .icon-btn[aria-label="Close"]');

// Change things after the backup
await page.click('.tab:has-text("Second note")', { button: 'right' });
await page.click('.menu-item:has-text("Move to Trash")');
await page.keyboard.press('Control+n');
await wait(200);
await page.keyboard.type('After backup');
await wait(900);
check((await tabTitles()).includes('After backup') && !(await tabTitles()).includes('Second note'), 'library changed after backup');

// Restore
await page.keyboard.press('Control+,');
await page.click('.drawer-tabs button:has-text("Data")');
await page.waitForSelector('.backup-row');
await page.click('.backup-row button:has-text("Restore")');
await page.waitForSelector('.modal.confirm');
check((await page.textContent('.confirm-body')).includes('2 notes'), 'restore asks with the backup summary');
const nav = page.waitForEvent('load', { timeout: 20000 }).catch(() => null);
await page.click('.modal.confirm button:has-text("Restore")');
await nav;
page = browser.contexts()[0].pages()[0];
await page.waitForSelector('.app');
await page.waitForTimeout(1000);
const after = await page.$$eval('.tab .tab-title', (els) => els.map((e) => e.textContent));
check(after.includes('Second note') && !after.includes('After backup'), `restored state is back (${JSON.stringify(after)})`);
await page.click('.tab:has-text("Before backup")');
await page.waitForTimeout(400);
const img = await page.$eval('.pane:not([hidden]) .ProseMirror img', (el) => el.naturalWidth).catch(() => 0);
check(img === 1, 'restored note still shows its image');
const chips = await page.$$eval('.tag-bar .tag-chip', (c) => c.map((x) => x.textContent));
check(chips.includes('Kept'), 'restored note keeps its tag');
const after2 = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('list_backups', { dir: null }));
check(after2.some((b) => b.kind === 'before'), 'a safety backup of the replaced library was made');

// Cleanup report: a just-pasted image is in use (and inside the 24 h grace anyway)
const report = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('attachment_report'));
check(report.files === 1 && report.unused.length === 0, `attachment report (${report.files} files, ${report.unused.length} unused)`);

// Image download only accepts web URLs
const bad = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('fetch_image', { url: 'file:///C:/Windows/win.ini' }).catch((e) => String(e)));
check(/only web images/.test(bad), 'fetch_image refuses non-web URLs');

// Export writer stays inside its folder
const escape = await page.evaluate((root) => window.__TAURI_INTERNALS__.invoke('write_export', { root, files: [{ path: '../escape.md', content: 'x' }] }).catch((e) => String(e)), exportDir);
check(/bad export path/.test(escape), 'export refuses paths outside the folder');
await page.evaluate((root) => window.__TAURI_INTERNALS__.invoke('write_export', { root, files: [{ path: 'Library/Meal: ideas.md', content: '# hi' }] }), exportDir);
check(existsSync(join(exportDir, 'Library', 'Meal  ideas.md')) && readFileSync(join(exportDir, 'Library', 'Meal  ideas.md'), 'utf8') === '# hi', 'export writes sanitised file names');
check(readdirSync(exportDir).length === 1, 'nothing written outside the export folder');

await page.click('.win-btn.close');
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
await browser.close().catch(() => {});
