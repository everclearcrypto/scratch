// Crash check: type, wait for autosave, then the caller force-kills the app.
// Phase "type" types text; phase "check" (after relaunch) confirms it survived.
import { chromium } from 'playwright-core';

const phase = process.argv[2];
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const page = browser.contexts()[0].pages()[0];
await page.waitForSelector('.app');

if (phase === 'type') {
  await page.keyboard.press('Control+n');
  await page.waitForTimeout(300);
  await page.keyboard.type('Crash survivor', { delay: 15 });
  await page.waitForTimeout(1000); // ~0.6 s debounce + write
  const npp = await page.evaluate(async () => {
    const tabs = await window.__TAURI_INTERNALS__.invoke('scan_notepadpp');
    return tabs ? tabs.map((t) => `${t.title}${t.unsaved ? ' (unsaved)' : ''}: ${t.text.length} chars`) : null;
  });
  console.log('notepad++ tabs seen:', JSON.stringify(npp));
  console.log('typed; ready to kill');
} else {
  await page.waitForTimeout(800);
  const tabs = await page.$$eval('.tab .tab-title', (els) => els.map((e) => e.textContent));
  console.log(tabs.includes('Crash survivor') ? 'ok: text typed 1 s before a hard kill survived' : `FAIL: lost after kill; tabs=${JSON.stringify(tabs)}`);
  await page.click('.win-btn.close');
}
await browser.close().catch(() => {});
