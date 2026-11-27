// Performance check against the real app with a large throwaway library.
//   node scripts/perf.mjs seed     — fills the library (2,000 notes, 50 images)
//   node scripts/perf.mjs measure  — after a restart: startup, search, lists, switching
import { chromium } from 'playwright-core';

const phase = process.argv[2];
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
let main;
for (const p of browser.contexts()[0].pages())
  if ((await p.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(() => null)) === 'main') main = p;
await main.waitForSelector('.app');

if (phase === 'seed') {
  const r = await main.evaluate(async () => {
    const inv = window.__TAURI_INTERNALS__.invoke;
    const words = 'teriyaki chicken dye trim moonlit submarine route ads budget client meeting refund laundry discord prompt plan scratch note library sync odin bahamut ffxiv glamour raid weekly grocery recipe health invoice email schedule follow up review'.split(' ');
    let seed = 7;
    const rnd = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
    const sentence = (k) => Array.from({ length: k }, () => words[rnd(words.length)]).join(' ');
    // 50 distinct small PNG-ish attachments (content differs so hashes differ)
    const atts = [];
    for (let i = 0; i < 50; i++) {
      const bytes = new Uint8Array(2048 + i).map((_, j) => (j * 31 + i) % 256);
      atts.push(await inv('save_attachment', bytes, { headers: { 'x-ext': 'png' } }));
    }
    const tags = Array.from({ length: 30 }, (_, i) => `Tag ${i + 1}`);
    const statuses = ['library', 'library', 'scratch', 'archived'];
    const now = Date.now();
    let made = 0;
    for (let b = 0; b < 20; b++) {
      const batch = [];
      for (let i = 0; i < 100; i++) {
        const n = b * 100 + i;
        const big = n % 400 === 0;
        const paras = big ? 600 : 3 + rnd(40);
        const lines = Array.from({ length: paras }, () => sentence(6 + rnd(14)));
        const plain = n % 5 === 0;
        const withImg = !plain && n % 7 === 0;
        const doc = {
          type: 'doc',
          content: [
            ...lines.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })),
            ...(withImg ? [{ type: 'image', attrs: { src: `att:${atts[n % 50]}`, alt: 'img' } }] : []),
          ],
        };
        const text = lines.join('\n');
        batch.push({
          id: `perf-${n}`, title: n % 3 ? null : `Note ${n} ${words[n % words.length]}`, untitledNumber: 1,
          format: plain ? 'plain' : 'rich', content: plain ? text : JSON.stringify(doc), plainText: text,
          status: statuses[n % 4], pinned: false, color: null, createdAt: now - n * 60000, updatedAt: now - n * 30000, openedAt: now - n * 30000,
          trashedAt: null, prevStatus: null, hasImages: withImg, tags: [tags[n % 30], tags[(n * 7) % 30]].slice(0, 1 + (n % 2)),
          searchTitle: lines[0].slice(0, 60), syntax: null, baseHlc: null,
        });
      }
      await inv('save_notes', { notes: batch });
      made += batch.length;
    }
    // Open 40 tabs like a heavy Notepad++ session.
    await inv('set_kv', { key: 'workspace', value: JSON.stringify({ openIds: Array.from({ length: 40 }, (_, i) => `perf-${i * 3 + 1}`), activeId: 'perf-1', closedStack: [], sidebarWidth: 260, alwaysOnTop: false }) });
    return made;
  });
  console.log(`seeded ${r} notes`);
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('quit_app')).catch(() => {});
} else {
  const t = async (label, fn) => {
    const start = Date.now();
    await fn();
    const ms = Date.now() - start;
    console.log(`${label.padEnd(44)} ${String(ms).padStart(5)} ms`);
    return ms;
  };
  await main.waitForFunction(() => performance.getEntriesByName('scratch-ready').length > 0, null, { timeout: 30000 });
  const ready = await main.evaluate(() => Math.round(performance.getEntriesByName('scratch-ready')[0].startTime));
  console.log(`${'startup to first paint (2,000 notes, 40 tabs)'.padEnd(44)} ${String(ready).padStart(5)} ms`);
  const mem = await main.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1));
  console.log(`${'JS heap after startup'.padEnd(44)} ${String(mem).padStart(5)} MB`);
  await t('search "glamour raid" (full-text, all notes)', async () => {
    await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('search_notes', { query: 'glamour raid', includeArchived: true, includeTrashed: false }));
  });
  await t('open Library view (~1,000 rows)', async () => {
    await main.click('.nav-row:has-text("Library")');
    await main.waitForSelector('.note-row');
    await main.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  });
  await t('filter Library by typing "budget"', async () => {
    await main.fill('.browser-search input', 'budget');
    await main.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  });
  await main.keyboard.press('Escape');
  const sw = [];
  for (let i = 0; i < 10; i++) {
    sw.push(
      await t(`switch to tab ${i + 2}`, async () => {
        await main.keyboard.press('Control+Tab');
        await main.waitForFunction(() => document.querySelector('.editor-card:not([hidden]) .pane:not([hidden]) .ProseMirror, .editor-card:not([hidden]) .pane:not([hidden]) .cm-content'));
        await main.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      }),
    );
  }
  await t('open the 600-line (50 KB) note via Ctrl+P', async () => {
    await main.keyboard.press('Control+p');
    await main.keyboard.type('Note 0 ');
    await main.keyboard.press('Enter');
    // CodeMirror only draws visible lines, so check the status bar's character count.
    await main.waitForFunction(() => document.querySelector('.pane:not([hidden]) .cm-content') && /\d{2,3},\d{3} chars/.test(document.querySelector('.statusbar')?.textContent ?? ''));
  });
  await t('type 40 characters into it', async () => {
    await main.keyboard.press('Control+End');
    await main.keyboard.type('the quick brown fox jumps over the lazy d');
  });
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('quit_app')).catch(() => {});
}
await browser.close().catch(() => {});
