// Phase 3 checks against the real app (throwaway data dir): plain editor,
// find & replace, rich<->plain conversion, attachments. "run", then "verify" after restart.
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
const rich = '.editor-card:not([hidden]) .pane:not([hidden]) .ProseMirror';
const cm = '.editor-card:not([hidden]) .pane:not([hidden]) .cm-content';
const richText = () => page.$eval(rich, (el) => el.innerText).catch(() => null);
const cmText = () => page.$eval(cm, (el) => el.innerText).catch(() => null);

if (phase === 'run') {
  // Rich note with formatting, then convert to plain and back
  await page.keyboard.press('Control+n');
  await wait(300);
  await page.keyboard.type('# Convert me');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- red apple');
  await page.keyboard.press('Enter');
  await page.keyboard.type('red pear');
  await wait(800);
  await page.click('.type-switch button:has-text("Plain")');
  await page.waitForSelector('.modal.confirm');
  await page.click('.modal.confirm button:has-text("Convert to plain text")');
  await wait(800);
  const plain = await cmText();
  check(plain?.includes('Convert me') && plain.includes('- red apple') && plain.includes('- red pear'), `rich → plain keeps text and list markers (${JSON.stringify(plain)})`);

  // Find & replace in plain (CodeMirror)
  await page.click(cm);
  await page.keyboard.press('Control+h');
  await page.waitForSelector('.find-bar');
  await page.fill('.find-bar input[placeholder="Find"]', 'red');
  await wait(200);
  check((await page.textContent('.find-status'))?.includes('of 2'), 'plain find counts matches');
  await page.fill('.find-bar input[placeholder^="Replace"]', 'green');
  await page.click('.find-bar button:has-text("All")');
  await wait(300);
  check((await cmText())?.includes('green apple') && !(await cmText())?.includes('red'), 'plain replace all');
  await page.keyboard.press('Escape');
  await page.click(cm);
  await page.keyboard.press('Control+z');
  await wait(200);
  check((await cmText())?.includes('red apple'), 'Ctrl+Z undoes plain replace all');

  // Syntax mode
  await page.selectOption('.syntax-select', 'markdown');
  await wait(400);
  check((await page.$$('.cm-content .ͼ1, .cm-content [class*="ͼ"]')).length > 0, 'markdown syntax colouring applied');

  // Back to rich, interpreting markdown
  await page.click('.type-switch button:has-text("Rich")');
  await page.waitForSelector('.modal.confirm');
  await page.click('.modal.confirm button:has-text("Use the Markdown formatting")');
  await wait(800);
  const h = await page.$$eval(`${rich} h1`, (e) => e.map((x) => x.textContent));
  const li = await page.$$eval(`${rich} li`, (e) => e.length);
  // Plain text from a conversion has no '#' (headings become plain lines), so only the lists come back as structure.
  check(li === 2 && (await richText())?.includes('Convert me'), `plain markdown → rich rebuilds the list (${h} / ${li})`);

  // Rich find & replace with regex groups, undo as one step
  await page.click(rich);
  await page.keyboard.press('Control+h');
  await page.fill('.find-bar input[placeholder="Find"]', '(red) (\\w+)');
  await page.click('.find-bar .opt[title="Regular expression"]');
  await wait(200);
  check((await page.textContent('.find-status'))?.includes('of 2'), 'rich regex find counts matches');
  await page.fill('.find-bar input[placeholder^="Replace"]', '$2 is $1');
  await page.click('.find-bar button:has-text("All")');
  await wait(300);
  const replaced = await richText();
  check(replaced?.includes('apple is red') && replaced.includes('pear is red'), 'rich regex replace with groups');
  await page.keyboard.press('Escape');
  await page.click(rich);
  await page.keyboard.press('Control+z');
  await wait(300);
  check((await richText())?.includes('red apple'), 'Ctrl+Z undoes rich replace all in one step');

  // Versions recorded before each conversion
  await page.keyboard.press('Control+Shift+H');
  await page.waitForSelector('.history-item');
  const kinds = await page.$$eval('.history-item', (r) => r.map((x) => x.textContent));
  check(kinds.filter((k) => /Before changing type/.test(k)).length >= 2, `a version is saved before each conversion (${kinds.length})`);
  await page.click('.history .icon-btn[aria-label="Close"]');

  // Attach a PDF by pasting a file
  await page.click(rich);
  await page.keyboard.press('Control+End');
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([new TextEncoder().encode('%PDF-1.4 test')], 'Dye chart.pdf', { type: 'application/pdf' }));
    document.querySelector('.editor-card:not([hidden]) .pane:not([hidden]) .ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await wait(800);
  const card = await page.$eval(`${rich} .file-card .fc-name`, (e) => e.textContent).catch(() => null);
  check(card === 'Dye chart.pdf', `pasted PDF shows as a file card (${card})`);

  // Programs are never opened
  const refused = await page.evaluate(async () => {
    const h = 'a'.repeat(64);
    try {
      await window.__TAURI_INTERNALS__.invoke('open_attachment', { file: `${h}.exe`, name: 'evil.exe' });
      return 'opened';
    } catch (e) {
      return String(e);
    }
  });
  check(/doesn't open programs/.test(refused), 'opening an .exe attachment is refused');
  const badLink = await page.evaluate(async () => {
    try {
      await window.__TAURI_INTERNALS__.invoke('open_url', { url: 'file:///C:/Windows/System32/calc.exe' });
      return 'opened';
    } catch (e) {
      return String(e);
    }
  });
  check(/Only web and email/.test(badLink), 'non-web links are refused');

  await wait(1200);
  await page.click('.win-btn.close');
} else {
  await wait(800);
  await page.click('.tab:has-text("Convert me")');
  await wait(400);
  check((await page.$eval(`${rich} .file-card .fc-name`, (e) => e.textContent).catch(() => null)) === 'Dye chart.pdf', 'file card survives restart');
  check((await page.$$eval(`${rich} li`, (e) => e.length)) === 2, 'converted rich note survives restart');
  await page.click('.win-btn.close');
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
await browser.close().catch(() => {});
