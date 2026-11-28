// Group restore, Library bulk actions and Focus mode (real app, throwaway data dir).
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
// Exercise the app-wide quit handler so the hidden capture window exits too.
const quit = () => page.evaluate(() =>
  window.__TAURI_INTERNALS__.invoke('plugin:event|emit', { event: 'app-quit', payload: null }),
).catch(() => {});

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
  await page.locator('.side-group[aria-label="Projects"] .group-head').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Close its 2 notes' }).click();
  await page.locator('.side-group[aria-label="Projects"] .row').first().waitFor({ state: 'detached' });
  await page.waitForTimeout(800);
  await quit();
  ok('quit requested');
} else if (phase === 'verify') {
  await page.waitForTimeout(800);
  const o = JSON.stringify(await outline());
  const want = JSON.stringify(['[Projects: ]', '--Misc--', 'Loose note', '[Reading list: ]']);
  if (o !== want) fail(`after restart: ${o}`);
  else ok(`groups, divider and order restored: ${o}`);
  await page.locator('.side-group[aria-label="Projects"] .group-head').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'View all notes' }).click();
  await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
  const listed = await page.locator('.browser .note-row .nr-title').allTextContents();
  if (listed.length !== 3 || !listed.includes('Projects closed')) fail(`group list: ${listed.join(', ')}`);
  else ok('group view lists the notes after restart');
  await page.getByRole('button', { name: 'Reopen all' }).click();
  const back = JSON.stringify(await outline());
  if (!back.includes('[Projects: Projects closed, Projects one, Projects two]')) fail(`could not reopen the group: ${back}`);
  else ok('reopened all group tabs from the saved workspace');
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

  // Group changes from the Library apply to both open and closed notes.
  await page.locator(row('Projects two')).click();
  await page.keyboard.press('Control+w');
  await page.locator('.nav-row').getByText('Library', { exact: true }).click();
  const libraryRow = (title) => page.locator('.browser .note-row', {
    has: page.locator('.nr-title').filter({ hasText: title }),
  });
  for (const title of ['Projects two', 'Loose note']) await libraryRow(title).click({ modifiers: ['Control'] });
  await page.getByRole('button', { name: 'Apply tags…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Apply tags' });
  await dialog.getByPlaceholder('Add tags…').fill('Handoff, Follow-up');
  await dialog.getByRole('button', { name: 'Apply tags', exact: true }).click();
  for (const title of ['Projects two', 'Loose note']) {
    const tags = await libraryRow(title).locator('.nr-tags').innerText();
    if (!tags.includes('Handoff') || !tags.includes('Follow-up')) fail(`bulk tags missing on ${title}`);
  }
  await page.getByRole('button', { name: 'Move to group…' }).click();
  await page.getByRole('menuitem', { name: 'New group…', exact: true }).click();
  await page.getByLabel('Name (e.g. Projects)').fill('Handoff');
  await page.getByRole('button', { name: 'Create group', exact: true }).click();
  const handoff = page.locator('.side-group[aria-label="Handoff"]');
  const handoffTabs = await handoff.locator('.row-title').allTextContents();
  if (JSON.stringify(handoffTabs) !== JSON.stringify(['Loose note'])) fail('bulk grouping changed whether notes were open');
  await handoff.locator('.group-head').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'View all notes' }).click();
  if (await page.locator('.browser .note-row').count() !== 2) fail('bulk grouping omitted a selected note');
  else ok('bulk tags and grouping applied to open and closed notes');

  // Entering Focus mode from a list and leaving it preserves the list and layout.
  await page.keyboard.press('Control+Alt+Enter');
  await page.locator('.app.focus-mode').waitFor();
  if (await page.locator('.sidebar').isVisible() || await page.locator('.tabbar').isVisible()) fail('focus mode left navigation visible');
  await page.keyboard.press('Control+Alt+Enter');
  await page.getByRole('heading', { name: 'Handoff', exact: true }).waitFor();
  if (!await page.locator('.sidebar').isVisible() || !await page.locator('.tabbar').isVisible()) fail('focus mode did not restore navigation');
  else ok('focus mode restored the group view and workspace');
  await quit();
}
await browser.close().catch(() => {});
