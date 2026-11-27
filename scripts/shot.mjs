// Design screenshots of the running dev server, using the installed Edge.
// Usage: node scripts/shot.mjs <outDir> [width] [height]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2] ?? 'shots';
const width = Number(process.argv[3] ?? 1280);
const height = Number(process.argv[4] ?? 900);
mkdirSync(out, { recursive: true });

const shots = JSON.parse(process.env.SHOTS ?? '[{"name":"default"}]');
const browser = await chromium.launch({ channel: 'msedge' });
for (const s of shots) {
  const page = await browser.newPage({ viewport: { width: s.width ?? width, height: s.height ?? height }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack ?? e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript((appearance) => {
    if (appearance) localStorage.setItem('scratch.settings', JSON.stringify(appearance));
  }, s.appearance ?? null);
  await page.goto('http://localhost:1420/' + (s.query ?? ''));
  await page.waitForSelector(s.wait ?? '.app');
  await page.waitForTimeout(400);
  for (const step of s.steps ?? []) {
    if (step.click) await page.click(step.click, step.button ? { button: step.button } : undefined);
    if (step.press) await page.keyboard.press(step.press);
    if (step.type) await page.keyboard.type(step.type);
    await page.waitForTimeout(step.wait ?? 200);
  }
  await page.screenshot({ path: join(out, `${s.name}.png`) });
  if (errors.length) console.log(`[${s.name}] errors:\n  ${errors.join('\n  ')}`);
  await page.close();
}
await browser.close();
console.log('done');
