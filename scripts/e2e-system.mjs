// Phase 5 checks against the real app (throwaway data dir): quick capture
// window, daily scratchpad, timestamps, clipboard note, close-to-tray, global
// shortcut registration, quitting via the tray path. "run", then "verify".
import { chromium } from 'playwright-core';
import { execSync } from 'node:child_process';

const phase = process.argv[2];
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const ctx = browser.contexts()[0];
const label = (p) => p.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(() => null);
async function pageFor(name) {
  for (let i = 0; i < 40; i++) {
    for (const p of ctx.pages()) if ((await label(p)) === name) return p;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no ${name} window`);
}
const main = await pageFor('main');
await main.waitForSelector('.app');
main.setDefaultTimeout(6000);
let failed = 0;
const check = (cond, msg) => {
  console.log(`${cond ? 'ok' : 'FAIL'}: ${msg}`);
  if (!cond) failed++;
};
const wait = (ms) => main.waitForTimeout(ms);
const invoke = (p, cmd, args) => p.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a).then((r) => ({ ok: r ?? true }), (e) => ({ error: String(e) })), [cmd, args]);
const emit = (p, event, payload) => p.evaluate(([e, pl]) => window.__TAURI_INTERNALS__.invoke('plugin:event|emit', { event: e, payload: pl }), [event, payload]);
const tabs = () => main.$$eval('.tab .tab-title', (els) => els.map((e) => e.textContent));
const running = () => {
  try {
    return execSync('tasklist /FI "IMAGENAME eq scratch.exe" /NH').toString().includes('scratch.exe');
  } catch {
    return false;
  }
};

if (phase === 'run') {
  // Global shortcut registration
  check(!(await invoke(main, 'set_capture_shortcut', { shortcut: 'Ctrl+Alt+K', enabled: true })).error, 'a custom quick-capture shortcut registers');
  const bad = await invoke(main, 'set_capture_shortcut', { shortcut: 'Ctrl+Nonsense', enabled: true });
  check(!!bad.error, `an invalid shortcut is rejected (${bad.error})`);
  check(!(await invoke(main, 'set_capture_shortcut', { shortcut: 'Ctrl+Shift+Space', enabled: true })).error, 'default shortcut re-registered');

  // Quick capture → Esc → note appears as a tab in the main window
  await invoke(main, 'open_capture');
  const cap = await pageFor('capture');
  await cap.waitForSelector('.capture .ProseMirror');
  await cap.click('.capture .ProseMirror');
  await cap.keyboard.type('Captured mid-game');
  await cap.waitForTimeout(700);
  check((await cap.textContent('.cf-status')) === 'Saved', 'capture saves while typing');
  await cap.keyboard.press('Escape');
  await wait(900);
  check((await tabs()).includes('Captured mid-game'), 'Esc hands the capture to the main window as a tab');
  check((await cap.$eval('.capture .ProseMirror', (e) => e.innerText.trim())) === '', 'capture window is fresh for next time');

  // Ctrl+Enter opens it in Scratch (active)
  await invoke(main, 'open_capture');
  await cap.click('.capture .ProseMirror');
  await cap.keyboard.type('Expand me');
  await cap.keyboard.press('Control+Enter');
  await wait(900);
  const active = await main.$eval('.tab.active .tab-title', (e) => e.textContent).catch(() => '');
  check(active === 'Expand me', `Ctrl+Enter opens the capture as the active note (${active})`);

  // An empty capture leaves nothing behind
  const before = (await tabs()).length;
  await invoke(main, 'open_capture');
  await cap.keyboard.press('Escape');
  await wait(600);
  check((await tabs()).length === before, 'an empty capture creates no note');

  // Daily scratchpad: created once, reopened after
  await main.bringToFront();
  await main.keyboard.press('Control+Shift+D');
  await wait(600);
  const heading = await main.$eval('.pane:not([hidden]) .ProseMirror h2', (e) => e.textContent).catch(() => '');
  const expected = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  check(heading === expected, `today's scratchpad has today's date (${heading})`);
  check((await main.$$eval('.tag-bar .tag-chip', (c) => c.map((x) => x.textContent))).includes('Daily'), 'daily note is tagged Daily');
  const count = (await tabs()).length;
  await main.keyboard.press('Control+n');
  await wait(200);
  await main.keyboard.press('Control+Shift+D');
  await wait(400);
  check((await tabs()).length === count + 1 && (await main.$eval('.tab.active .tab-title', (e) => e.textContent)) === expected, 'second time reopens the same daily note');

  // Timestamps at the cursor
  await main.click('.pane:not([hidden]) .ProseMirror');
  await main.keyboard.press('Control+End');
  await main.keyboard.press('Alt+Shift+D');
  await wait(150);
  const longDate = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  check((await main.$eval('.pane:not([hidden]) .ProseMirror', (e) => e.innerText)).includes(longDate), `Alt+Shift+D inserts the date (${longDate})`);
  await main.keyboard.press('Alt+Shift+T');
  await wait(150);
  check(/\d{1,2}:\d{2} (AM|PM)/.test(await main.$eval('.pane:not([hidden]) .ProseMirror', (e) => e.innerText)), 'Alt+Shift+T inserts the time');

  // New note from clipboard (via the tray action)
  const wrote = await main.evaluate(() => navigator.clipboard.writeText('From the clipboard').then(() => true, (e) => String(e)));
  if (wrote === true) {
    await emit(main, 'tray-action', 'clipboard-note');
    await wait(900);
    check((await main.$eval('.pane:not([hidden]) .ProseMirror', (e) => e.innerText)).includes('From the clipboard'), 'tray "New note from clipboard" pastes into a new note');
    await emit(main, 'tray-action', 'append-clipboard');
    await wait(900);
    check((await main.$eval('.pane:not([hidden]) .ProseMirror', (e) => e.innerText)).includes('From the clipboard'), 'tray "Append clipboard" adds to the daily note');
  } else check(false, `clipboard write blocked: ${wrote}`);

  // Close button: asks first time, then keeps running in the tray
  await main.click('.win-btn.close');
  await main.waitForSelector('.modal.confirm');
  check((await main.textContent('.modal.confirm h2')) === 'Keep Scratch running in the tray?', 'first close asks about the tray');
  await main.click('.modal.confirm button:has-text("Keep in tray")');
  await wait(1200);
  check(running(), 'app keeps running after closing the window');
  await invoke(cap, 'show_main_window');
  await wait(500);

  // Quit through the tray path: type, then "Exit" — the edit must be saved first.
  await main.keyboard.press('Control+n');
  await wait(200);
  await main.keyboard.type('Typed right before Exit');
  await emit(main, 'app-quit', null);
  for (let i = 0; i < 30 && running(); i++) await new Promise((r) => setTimeout(r, 200));
  check(!running(), 'Exit from the tray quits the app');
} else {
  await wait(800);
  const t = await tabs();
  check(t.includes('Typed right before Exit'), 'text typed right before Exit was saved');
  check(t.includes('Captured mid-game') && t.includes('Expand me'), 'captured notes survive restart');
  const s = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('load_settings'));
  check(JSON.parse(s).closeToTray === true, 'the "keep in tray" choice was remembered');

  // The real global hotkey, pressed at the OS level, shows the capture window.
  const cap = await pageFor('capture');
  const visible = () => cap.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:window|is_visible', { label: 'capture' })).then((v) => (v ? 'visible' : 'hidden'));
  check((await visible()) === 'hidden', 'capture window starts hidden');
  execSync(`powershell -NoProfile -ExecutionPolicy Bypass -File "${new URL('./press-hotkey.ps1', import.meta.url).pathname.slice(1)}"`);
  let shown = false;
  for (let i = 0; i < 20 && !shown; i++) {
    await wait(150);
    shown = (await visible()) === 'visible';
  }
  check(shown, 'Ctrl+Shift+Space pressed anywhere shows quick capture');
  await cap.keyboard.press('Escape');
  await wait(500);
  check((await visible()) === 'hidden', 'Esc hides it again');

  // Start with Windows: only exercised when it's currently off, and switched off again.
  const was = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:autostart|is_enabled'));
  if (!was) {
    await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:autostart|enable'));
    const on = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:autostart|is_enabled'));
    const run = execSync('reg query HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run').toString();
    await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:autostart|disable'));
    const off = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:autostart|is_enabled'));
    check(on && /--hidden/.test(run) && !off, 'Start with Windows adds a --hidden login entry and removes it again');
  } else console.log('skip: Start with Windows already on, left untouched');
  // Leave the throwaway profile quitting normally
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('quit_app'));
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
await browser.close().catch(() => {});
