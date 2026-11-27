// Phase 7 checks in the real app (throwaway data): command palette, smart
// collections, templates, split view, custom colours. "run", then "verify".
import { chromium } from 'playwright-core';

const phase = process.argv[2];
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
let main;
for (const p of browser.contexts()[0].pages())
  if ((await p.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(() => null)) === 'main') main = p;
await main.waitForSelector('.app');
main.setDefaultTimeout(6000);
let failed = 0;
const check = (cond, msg) => {
  console.log(`${cond ? 'ok' : 'FAIL'}: ${msg}`);
  if (!cond) failed++;
};
const wait = (ms) => main.waitForTimeout(ms);
const tabs = () => main.$$eval('.tab .tab-title', (els) => els.map((e) => e.textContent));
const palette = async (q) => {
  await main.keyboard.press('Control+Shift+P');
  await main.waitForSelector('.palette input');
  await main.keyboard.type(q);
  await wait(150);
  await main.keyboard.press('Enter');
  await wait(400);
};

if (phase === 'run') {
  // Two tagged library notes
  for (const [text, tag] of [['Raid plan for Friday', 'FFXIV'], ['Dye list', 'FFXIV/Dyes']]) {
    await main.keyboard.press('Control+n');
    await wait(200);
    await main.keyboard.type(text);
    await wait(500);
    await main.keyboard.press('Control+s');
    await main.click('.tag-input');
    await main.keyboard.type(tag);
    await main.keyboard.press('Enter');
    await main.click('.modal button:has-text("Save to Library")');
    await wait(300);
  }

  // Command palette runs actions
  await palette('dark mode');
  await palette('theme rose');
  check((await main.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg1').trim())) === '#191724', 'palette switched the theme (Rosé Pine)');
  const before = (await tabs()).length;
  await palette('new plain');
  check((await tabs()).length === before + 1 && !!(await main.$('.pane:not([hidden]) .cm-content')), 'palette made a new plain-text note');

  // Smart collection: tag FFXIV includes nested FFXIV/Dyes
  await main.click('.nav-row:has-text("Library")');
  await main.click('.browser-tags .filter-tag:has-text("FFXIV") >> nth=0');
  await wait(300);
  const rows = await main.$$eval('.note-row .nr-title', (r) => r.map((x) => x.textContent));
  check(rows.length === 2, `FFXIV filter includes nested FFXIV/Dyes (${rows.length})`);
  await main.click('button:has-text("Save as collection")');
  await main.fill('.modal input[name="value"]', 'Everything FFXIV');
  await main.click('.modal button:has-text("Save")');
  await wait(400);
  check((await main.textContent('.browser-head h1')) === 'Everything FFXIV', 'collection opens after saving');
  const side = await main.$eval('.nav-row:has-text("Everything FFXIV") .nav-count', (e) => e.textContent).catch(() => '');
  check(side === '2', `collection shows in the sidebar with a live count (${side})`);
  await main.keyboard.press('Escape');

  // Template: save one with a placeholder, create a note from it
  await main.keyboard.press('Control+n');
  await wait(200);
  await main.keyboard.type('Check-in {{date}}');
  await wait(500);
  await main.click('.tab.active', { button: 'right' });
  await main.click('.menu-item:has-text("Save as template")');
  await main.fill('.modal input[name="value"]', 'Monthly check-in');
  await main.click('.modal button:has-text("Save template")');
  await wait(300);
  await main.click('.tabbar .split-more');
  await main.click('.menu-item:has-text("Monthly check-in")');
  await wait(500);
  const longDate = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const t = await main.$eval('.pane:not([hidden]) .ProseMirror', (e) => e.innerText).catch(() => '');
  check(t.includes(`Check-in ${longDate}`), `new note from template fills {{date}} (${t.trim()})`);

  // Split view: put the raid note on the right and type in it
  await main.click('.tab:has-text("Raid plan")', { button: 'right' });
  await main.click('.menu-item:has-text("Open in split view")');
  await wait(500);
  check(!!(await main.$('.split-card')), 'split view opens');
  await main.click('.split-card .ProseMirror');
  await main.keyboard.press('Control+End');
  await main.keyboard.type(' — edited in split');
  await wait(900);
  check((await main.textContent('.split-card .split-title')).startsWith('Raid plan'), 'split shows the chosen note');

  // Custom colour
  await main.keyboard.press('Control+,');
  await main.click('.link-btn:has-text("Customise")');
  await main.$eval('.color-cell input', (el) => {
    // React ignores plain `el.value =`; go through the native setter.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '#ff0088');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(300);
  check((await main.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--a1').trim())) === '#ff0088', 'custom gradient colour applies live');
  await main.keyboard.press('Escape');
  await wait(1000);
  await main.click('.win-btn.close');
  await main.waitForSelector('.modal.confirm').then(() => main.click('.modal.confirm button:has-text("Quit")')).catch(() => {});
} else {
  await wait(800);
  check(!!(await main.$('.nav-row:has-text("Everything FFXIV")')), 'collection survives restart');
  check((await main.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--a1').trim())) === '#ff0088', 'custom colour survives restart');
  await main.click('.tabbar .split-more');
  check(!!(await main.$('.menu-item:has-text("Monthly check-in")')), 'template survives restart');
  await main.keyboard.press('Escape');
  await main.click('.tab:has-text("Raid plan")');
  await wait(400);
  check((await main.$eval('.pane:not([hidden]) .ProseMirror', (e) => e.innerText)).includes('edited in split'), 'text typed in split view was saved');
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('quit_app'));
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
await browser.close().catch(() => {});
