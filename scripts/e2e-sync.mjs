// Two "PCs" (separate data dirs, run one after the other) syncing through a
// shared folder in the real app. Phases: odin1 → baha1 → odin2 → baha2 → odin3.
// Usage: node scripts/e2e-sync.mjs <phase> <sharedFolder>
import { chromium } from 'playwright-core';

const [phase, shared] = process.argv.slice(2);
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const ctx = browser.contexts()[0];
let main;
for (const p of ctx.pages()) if ((await p.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(() => null)) === 'main') main = p;
await main.waitForSelector('.app');
main.setDefaultTimeout(8000);
let failed = 0;
const check = (cond, msg) => {
  console.log(`${cond ? 'ok' : 'FAIL'}: [${phase}] ${msg}`);
  if (!cond) failed++;
};
const wait = (ms) => main.waitForTimeout(ms);
const invoke = (cmd, args) => main.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [cmd, args]);
const tabs = () => main.$$eval('.tab .tab-title', (els) => els.map((e) => e.textContent));
const editorText = () => main.$eval('.editor-card:not([hidden]) .pane:not([hidden]) .ProseMirror', (e) => e.innerText).catch(() => '');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5/hPwAHAgL/0ZdkHgAAAABJRU5ErkJggg==';

async function setup(name) {
  await invoke('sync_set_device_name', { name });
  await invoke('sync_set_config', { provider: 'folder', folder: shared });
}
async function syncViaUi() {
  await main.keyboard.press('Control+,');
  await main.click('.drawer-tabs button:has-text("Sync")');
  await main.waitForSelector('button:has-text("Sync now")');
  await main.click('button:has-text("Sync now")');
  await main.waitForFunction(() => !document.querySelector('.drawer .spin'), null, { timeout: 15000 });
  await wait(800);
  await main.click('.drawer .icon-btn[aria-label="Close"]');
}
async function openFromSearch(term) {
  await main.keyboard.press('Control+Shift+F');
  await main.fill('.browser-search input', term);
  await wait(500);
  await main.click('.note-row');
  await wait(600);
}
const quit = () => main.evaluate(() => window.__TAURI_INTERNALS__.invoke('quit_app')).catch(() => {});

if (phase === 'odin1') {
  await setup('Odin');
  await main.keyboard.press('Control+n');
  await wait(300);
  await main.keyboard.type('Sync me across PCs');
  await main.keyboard.press('Enter');
  await main.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'a.png', { type: 'image/png' }));
    document.querySelector('.pane:not([hidden]) .ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, PNG);
  await wait(500);
  await main.keyboard.press('Control+s');
  await main.click('.tag-input');
  await main.keyboard.type('Shared');
  await main.keyboard.press('Enter');
  await main.click('.modal button:has-text("Save to Library")');
  await wait(900);
  await syncViaUi();
  const status = await main.textContent('.statusbar').catch(() => '');
  check(/synced/.test(status), `status bar shows synced (${status.match(/Personal[^·]*·[^A-Z]*/)?.[0]})`);
  // A Work library stays local by default.
  await main.click('.library-chip');
  await main.click('.menu-item:has-text("New library")');
  await main.fill('.modal input[name="value"]', 'Work');
  const reload = main.waitForEvent('load', { timeout: 20000 }).catch(() => null);
  await main.click('.modal button:has-text("Create")');
  await reload;
  await main.waitForSelector('.app');
  await wait(800);
  check((await main.textContent('.library-chip')).includes('Work'), 'switched to the new Work library');
  const info = await invoke('sync_info');
  check(info.config.provider === '' || info.config.provider === 'off', 'Work library is not synced by default');
  await main.keyboard.press('Control+n');
  await main.keyboard.type('Confidential work note');
  await wait(900);
  await invoke('switch_library', { id: 'personal' });
  await quit();
} else if (phase === 'baha1') {
  await setup('Bahamut');
  await syncViaUi();
  await openFromSearch('sync me');
  check((await editorText()).includes('Sync me across PCs'), 'note from Odin arrived');
  const img = await main.$eval('.pane:not([hidden]) .ProseMirror img', (e) => e.naturalWidth).catch(() => 0);
  check(img === 1, 'its image arrived too');
  check((await main.$$eval('.tag-bar .tag-chip', (c) => c.map((x) => x.textContent))).includes('Shared'), 'its tag arrived');
  await main.keyboard.press('Control+Shift+F');
  await main.fill('.browser-search input', 'confidential');
  await wait(500);
  check((await main.$$('.note-row')).length === 0, 'the Work note did NOT travel');
  await main.keyboard.press('Escape');
  // Edit here but quit before syncing (offline edit).
  await main.click('.tab:has-text("Sync me")');
  await main.click('.pane:not([hidden]) .ProseMirror');
  await main.keyboard.press('Control+End');
  await main.keyboard.type(' — Bahamut was here');
  await wait(900);
  await quit();
} else if (phase === 'odin2') {
  // Odin edits the same note without having seen Bahamut's edit.
  await main.click('.tab:has-text("Sync me")').catch(async () => openFromSearch('sync me'));
  await main.click('.pane:not([hidden]) .ProseMirror');
  await main.keyboard.press('Control+End');
  await main.keyboard.type(' — Odin was here');
  await wait(900);
  await syncViaUi();
  await quit();
} else if (phase === 'baha2') {
  await syncViaUi();
  await wait(500);
  check((await main.$$('.nav-row.conflicts')).length === 1, 'Conflicts shows up in the sidebar');
  await main.click('.nav-row.conflicts');
  await main.click('.note-row');
  await wait(600);
  check(!!(await main.$('.conflict-bar')), 'conflict banner on the copy');
  const bar = await main.textContent('.conflict-bar');
  check(/Bahamut|Odin/.test(bar), `banner names the PC (${bar.slice(0, 90)})`);
  await main.click('.conflict-bar button:has-text("Compare")');
  await main.waitForSelector('.diff');
  check((await main.$$('.dl.add, .dl.del')).length > 0, 'compare shows the differences');
  await main.click('.modal-actions button:has-text("Use the copy")');
  await wait(900);
  const text = await editorText();
  check(/was here/.test(text), `chose a version (${text.trim().split('\n')[0].slice(-40)})`);
  await syncViaUi();
  await quit();
} else if (phase === 'odin3') {
  await syncViaUi();
  await openFromSearch('sync me');
  const text = await editorText();
  const both = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('load_index'));
  const live = both.filter((n) => n.status !== 'trashed' && /Sync me/.test(n.plainText));
  check(live.length === 1, `both PCs converge on one live note (${live.length})`);
  check(/was here/.test(text), 'the chosen version reached Odin');
  await quit();
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
await browser.close().catch(() => {});
