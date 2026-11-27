// Library, search, versions, archive and trash against the real app (throwaway data dir).
// Phase "run" does everything; phase "verify" runs after a restart.
import { chromium } from 'playwright-core';

const phase = process.argv[2];
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
let page;
for (const p of browser.contexts()[0].pages())
  if ((await p.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(() => null)) === 'main') page = p;
page ??= browser.contexts()[0].pages()[0];
await page.waitForSelector('.app');
page.setDefaultTimeout(5000);
let failed = 0;
const check = (cond, msg) => {
  console.log(`${cond ? 'ok' : 'FAIL'}: ${msg}`);
  if (!cond) failed++;
};
const wait = (ms) => page.waitForTimeout(ms);
const editorText = () => page.$eval('.editor-card:not([hidden]) .pane:not([hidden]) .ProseMirror', (el) => el.innerText).catch(() => '');
const tabTitles = () => page.$$eval('.tab .tab-title', (els) => els.map((e) => e.textContent));

if (phase === 'run') {
  // Library + tags
  await page.keyboard.press('Control+n');
  await wait(300);
  await page.keyboard.type('Moonlit dye guide');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Trim colour #8D99AE on every piece');
  await wait(700);
  await page.keyboard.press('Control+s');
  await page.waitForSelector('.modal.small');
  await page.click('.tag-input');
  await page.keyboard.type('FFXIV');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Reference');
  await page.keyboard.press('Enter');
  await page.click('button:has-text("Save & close")');
  await wait(400);
  check(!(await tabTitles()).includes('Moonlit dye guide'), 'Save & close removed the tab');

  // Full-text search
  await page.keyboard.press('Control+Shift+F');
  await page.fill('.browser-search input', 'moonl');
  await wait(500);
  const snippet = await page.$eval('.note-row .nr-title', (el) => el.textContent).catch(() => '');
  check(snippet.includes('Moonlit dye guide'), 'search finds the note by word prefix');
  await page.fill('.browser-search input', 'reference trim');
  await wait(500);
  check((await page.$$('.note-row')).length === 1, 'search matches tags + body words together');
  const marked = await page.$$eval('.note-row .nr-snippet mark', (m) => m.map((x) => x.textContent));
  check(marked.some((t) => /trim/i.test(t)), `matches are highlighted (${JSON.stringify(marked)})`);
  await page.click('.note-row');
  await wait(600);
  check((await tabTitles()).includes('Moonlit dye guide'), 'opening a search result reopens the tab');
  const chips = await page.$$eval('.tag-bar .tag-chip', (c) => c.map((x) => x.textContent));
  check(chips.join(',') === 'FFXIV,Reference', `tags shown on the note (${chips})`);

  // Versions: save one, change the text, restore as a new note, then replace current
  await page.click('.editor-card:not([hidden]) .toolbar button[title^="Version history"]');
  await page.waitForSelector('.history');
  await page.click('button:has-text("Save version now")');
  await wait(500);
  check((await page.$$('.history-item')).length >= 1, 'manual version saved');
  await page.keyboard.press('Escape');
  await page.click('.history .icon-btn[aria-label="Close"]').catch(() => {});
  await wait(200);
  await page.click('.editor-card:not([hidden]) .pane:not([hidden]) .ProseMirror');
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' EXTRA');
  await wait(800);
  await page.keyboard.press('Control+Shift+H');
  await page.waitForSelector('.history-item');
  await page.click('.history-item');
  await wait(300);
  await page.click('button:has-text("Compare with now")');
  await wait(200);
  check((await page.$$('.dl.add')).length >= 1, 'compare view shows the added line');
  await page.click('button:has-text("Restore as new note")');
  await wait(600);
  const restored = (await tabTitles()).find((t) => t?.includes('(from'));
  check(!!restored, `restored as a new tab (${restored})`);
  check(!(await editorText()).includes('EXTRA'), 'the restored copy has the old text');

  await page.click(`.tab:has-text("Moonlit dye guide") >> nth=0`);
  await wait(300);
  check((await editorText()).includes('EXTRA'), 'the original still has the new text');
  await page.keyboard.press('Control+Shift+H');
  await page.waitForSelector('.history-item');
  await page.click('.history-item >> nth=0');
  await wait(300);
  await page.click('button:has-text("Replace current…")');
  await page.click('button:has-text("Replace current text")');
  await wait(800);
  check(!(await editorText()).includes('EXTRA'), 'replace current put the old text back');
  await page.click('.editor-card:not([hidden]) .pane:not([hidden]) .ProseMirror');
  await page.keyboard.press('Control+z');
  await wait(400);
  check((await editorText()).includes('EXTRA'), 'Ctrl+Z undoes the replace');

  // Archive and restore
  await page.click('.tab.active', { button: 'right' });
  await page.click('.menu-item:has-text("Archive")');
  await wait(400);
  check(!(await tabTitles()).includes('Moonlit dye guide'), 'archive closes the tab');
  await page.click('.nav-row:has-text("Archive")');
  await wait(300);
  check((await page.$$('.note-row')).length === 1, 'note is in the Archive view');
  await page.click('.note-row', { button: 'right' });
  await page.click('.menu-item:has-text("Restore to Library")');
  await wait(300);
  await page.click('.nav-row:has-text("Library")');
  await wait(300);
  const lib = await page.$$eval('.note-row .nr-title', (els) => els.map((e) => e.textContent));
  check(lib.some((t) => t.includes('Moonlit dye guide')), 'restored note is back in the Library');
  await page.keyboard.press('Escape');

  // Trash: undo, then delete forever
  const before = (await tabTitles()).length;
  await page.click('.tab.active', { button: 'right' });
  await page.click('.menu-item:has-text("Move to Trash")');
  await wait(300);
  await page.click('.toast-action');
  await wait(300);
  check((await tabTitles()).length === before, 'Undo brings a trashed note back to its tab');
  const victim = (await tabTitles()).find((t) => t?.includes('(from'));
  await page.click(`.tab:has-text("(from")`, { button: 'right' });
  await page.click('.menu-item:has-text("Move to Trash")');
  await wait(300);
  await page.click('.nav-row:has-text("Trash")');
  await wait(300);
  await page.click('.note-row input[type="checkbox"]');
  await page.click('button:has-text("Delete forever")');
  await page.click('.bulk-bar button:has-text("forever")');
  await wait(300);
  check((await page.$$('.note-row')).length === 0, `deleted forever (${victim})`);
  await page.keyboard.press('Escape');
  await wait(1200);
  await page.click('.win-btn.close');
} else {
  await wait(800);
  await page.keyboard.press('Control+Shift+F');
  await page.fill('.browser-search input', 'moonlit');
  await wait(500);
  const rows = await page.$$eval('.note-row', (r) => r.map((x) => x.textContent));
  check(rows.length === 1 && rows[0].includes('FFXIV') && rows[0].includes('Reference'), 'library note and tags survive restart');
  await page.click('.note-row');
  await wait(500);
  await page.keyboard.press('Control+Shift+H');
  await page.waitForSelector('.history-item');
  const reasons = await page.$$eval('.history-item', (r) => r.map((x) => x.textContent));
  check(reasons.some((r) => /Before a restore/.test(r)) && reasons.some((r) => /Saved by you/.test(r)), `versions survive restart (${reasons.length})`);
  check(!(await page.$('.nav-row:has-text("Trash") .nav-count')), 'Trash is empty after delete forever');
  await page.keyboard.press('Escape');
  await page.click('.history .icon-btn[aria-label="Close"]').catch(() => {});
  await page.click('.win-btn.close');
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
await browser.close().catch(() => {});
