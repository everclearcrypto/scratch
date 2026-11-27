// Sidebar groups and dividers survive a restart (real app, throwaway data dir).
// Run through scripts/e2e-all.ps1, or by hand like scripts/e2e.mjs:
//   node scripts/e2e-groups.mjs create   then, after relaunch,   node scripts/e2e-groups.mjs verify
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

const outline = () =>
  page.$$eval('.side-list > *', (els) =>
    els
      .map((el) => {
        if (el.classList.contains('side-group'))
          return `[${el.querySelector('.group-name').textContent}${el.classList.contains('folded') ? ' (folded)' : ''}: ${[...el.querySelectorAll('.row-title')].map((t) => t.textContent).join(', ')}]`;
        if (el.classList.contains('side-divider')) return `--${el.textContent}--`;
        if (el.classList.contains('row')) return el.querySelector('.row-title')?.textContent;
        return null;
      })
      .filter(Boolean),
  );
const row = (title) => `.side-list .row:has(.row-title:text-is("${title}"))`;

async function note(text) {
  await page.keyboard.press('Control+Shift+n');
  await page.waitForTimeout(300);
  await page.keyboard.type(text);
  await page.waitForTimeout(300);
}

if (phase === 'create') {
  await note('Energize one');
  await note('Energize two');
  await note('Loose note');
  await page.click(row('Energize one'), { button: 'right' });
  await page.click('.menu-item:has-text("Add to group")');
  await page.click('.submenu .menu-item:has-text("New group")');
  await page.keyboard.type('Energize');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await page.click(row('Energize two'), { button: 'right' });
  await page.click('.menu-item:has-text("Add to group")');
  await page.click('.submenu .menu-item:has-text("Energize")');
  await page.waitForTimeout(300);
  await page.click(row('Energize two'), { button: 'right' });
  await page.click('.menu-item:has-text("Add divider below")');
  await page.waitForTimeout(300);
  await page.dblclick('.side-divider');
  await page.keyboard.type('Misc');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  // A closed note keeps its group.
  await note('Energize closed');
  await page.click(row('Energize closed'), { button: 'right' });
  await page.click('.menu-item:has-text("Add to group")');
  await page.click('.submenu .menu-item:has-text("Energize")');
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+w');
  await page.waitForTimeout(300);
  const o = JSON.stringify(await outline());
  const want = JSON.stringify(['[Energize: Energize one, Energize two]', '--Misc--', 'Loose note']);
  if (o !== want) fail(`before restart: ${o}`);
  else ok(`arranged: ${o}`);
  await page.waitForTimeout(800);
  await page.click('.win-btn.close');
  ok('quit requested');
} else if (phase === 'verify') {
  await page.waitForTimeout(800);
  const o = JSON.stringify(await outline());
  const want = JSON.stringify(['[Energize: Energize one, Energize two]', '--Misc--', 'Loose note']);
  if (o !== want) fail(`after restart: ${o}`);
  else ok(`groups, divider and order restored: ${o}`);
  const color = await page.$eval('.side-group', (el) => el.style.getPropertyValue('--gc'));
  if (!color.includes('--tab-')) fail(`group colour lost (${color})`);
  else ok(`group colour kept (${color})`);
  const chip = await page.$eval('.tab-group-chip', (el) => el.textContent).catch(() => null);
  if (chip !== 'Energize') fail(`tab bar chip: ${chip}`);
  else ok('tab bar shows the group');
  await page.keyboard.press('Control+Shift+t');
  await page.waitForTimeout(500);
  const back = JSON.stringify(await outline());
  if (!back.includes('[Energize: Energize one, Energize two, Energize closed]')) fail(`reopened note not back in its group: ${back}`);
  else ok('a closed group note rejoins its group when reopened');
  await page.click('.win-btn.close');
}
await browser.close().catch(() => {});
