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
  await note('Projects one');
  await note('Projects two');
  await note('Loose note');
  await page.click(row('Projects one'), { button: 'right' });
  await page.click('.menu-item:has-text("Add to group")');
  await page.click('.submenu .menu-item:has-text("New group")');
  await page.keyboard.type('Projects');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await page.click(row('Projects two'), { button: 'right' });
  await page.click('.menu-item:has-text("Add to group")');
  await page.click('.submenu .menu-item:has-text("Projects")');
  await page.waitForTimeout(300);
  await page.click(row('Projects two'), { button: 'right' });
  await page.click('.menu-item:has-text("Add divider below")');
  await page.waitForTimeout(300);
  await page.dblclick('.side-divider');
  await page.keyboard.type('Misc');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  // A closed note keeps its group.
  await note('Projects closed');
  await page.click(row('Projects closed'), { button: 'right' });
  await page.click('.menu-item:has-text("Add to group")');
  await page.click('.submenu .menu-item:has-text("Projects")');
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+w');
  await page.waitForTimeout(300);
  await page.click('.side-end', { button: 'right' });
  await page.click('.menu-item:has-text("New group…")');
  await page.locator('input[name="value"]').fill('Reading list');
  await page.getByRole('button', { name: 'Create group' }).click();
  const o = JSON.stringify(await outline());
  const want = JSON.stringify(['[Projects: Projects one, Projects two]', '--Misc--', 'Loose note', '[Reading list: ]']);
  if (o !== want) fail(`before restart: ${o}`);
  else ok(`arranged: ${o}`);
  await page.waitForTimeout(800);
  await page.click('.win-btn.close');
  ok('quit requested');
} else if (phase === 'verify') {
  await page.waitForTimeout(800);
  const o = JSON.stringify(await outline());
  const want = JSON.stringify(['[Projects: Projects one, Projects two]', '--Misc--', 'Loose note', '[Reading list: ]']);
  if (o !== want) fail(`after restart: ${o}`);
  else ok(`groups, divider and order restored: ${o}`);
  const color = await page.$eval('.side-group', (el) => el.style.getPropertyValue('--gc'));
  if (!color.includes('--tab-')) fail(`group colour lost (${color})`);
  else ok(`group colour kept (${color})`);
  const group = page.locator('.tab-group[aria-label="Projects"]');
  const header = await group.locator('.tab-group-chip').boundingBox();
  const tabs = await group.locator('.tab-group-tabs').boundingBox();
  if (!header || !tabs || header.y + header.height > tabs.y) fail('tab bar group title should be above its tabs');
  else ok('tab bar shows the title above the grouped tabs');
  await page.locator('.tab-group[aria-label="Reading list"] .tab-group-chip').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete group' }).click();
  if ((await outline()).some((item) => item.includes('Reading list'))) fail('deleted group still visible');
  else ok('empty group can be deleted from the tab bar');
  await page.keyboard.press('Control+Shift+t');
  await page.waitForTimeout(500);
  const back = JSON.stringify(await outline());
  if (!back.includes('[Projects: Projects one, Projects two, Projects closed]')) fail(`reopened note not back in its group: ${back}`);
  else ok('a closed group note rejoins its group when reopened');
  await page.click('.win-btn.close');
}
await browser.close().catch(() => {});
