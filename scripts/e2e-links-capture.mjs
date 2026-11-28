// Note links, attachment search, and capture destinations in a throwaway desktop library.
import assert from 'node:assert/strict';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const data = process.env.SCRATCH_DATA_DIR;
assert.ok(data, 'Set SCRATCH_DATA_DIR to an isolated test library');
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
async function pageFor(label) {
  for (let i = 0; i < 60; i++) {
    for (const page of browser.contexts()[0].pages()) {
      const found = await page.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(() => null);
      if (found === label) return page;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Scratch window ${label} did not load`);
}
const [main, capture] = await Promise.all([pageFor('main'), pageFor('capture')]);
main.setDefaultTimeout(8000);
capture.setDefaultTimeout(8000);
const invoke = (command, args) => main.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [command, args]);
const editor = main.locator('.pane:not([hidden]) .ProseMirror');
const tab = (name) => main.locator('.tab', { has: main.locator('.tab-title').filter({ hasText: name }) });
const palette = async (query) => {
  await main.keyboard.press('Control+k');
  await main.getByPlaceholder('Type a command…').fill(query);
  await main.keyboard.press('Enter');
};
const create = async (title) => {
  await main.keyboard.press('Control+n');
  await editor.fill(title);
  await tab(title).waitFor();
};
const chooseDestination = async (nextClip) => {
  await main.getByPlaceholder(/Append to a note in/).fill('Nightly destination');
  await main.keyboard.press('Enter');
  if (nextClip) await main.locator('.append-source').filter({ hasText: nextClip }).waitFor();
  else await main.getByPlaceholder(/Append to a note in/).waitFor({ state: 'detached' });
};
const destination = async () => (await invoke('load_index')).find((n) => n.plainText.startsWith('Nightly destination'));

try {
  await main.locator('.app').waitFor();
  await capture.locator('.ProseMirror').waitFor();
  if (process.argv[2] === 'verify') {
    await tab('Nightly destination').waitFor();
    const target = await destination();
    for (const text of ['Quick Capture text', 'A queued web clip']) assert.ok(target.plainText.includes(text), `Missing ${text}`);
    const matches = await invoke('search_notes', { query: 'Marble.Q4_Report.pdf', includeArchived: false, includeTrashed: false });
    assert.equal(matches[0].id, target.id);
    assert.equal(matches[0].attachmentMatch, true);
    assert.equal((await invoke('list_backlinks', { ids: [target.id] })).length, 1);
    console.log('Capture content, filename search, and backlinks persisted after restart.');
  } else {
    await create('Nightly destination');
    await editor.evaluate((node) => {
      const clipboardData = new DataTransfer();
      clipboardData.items.add(new File(['test fixture'], 'Marble.Q4_Report.pdf', { type: 'application/pdf' }));
      node.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    });
    await editor.getByText('Marble.Q4_Report.pdf', { exact: true }).waitFor();
    await create('Nightly link source');
    await main.keyboard.press('End');
    await main.keyboard.press('Enter');
    await palette('insert note link');
    await main.getByPlaceholder('Choose a note to link to…').fill('Nightly destination');
    await main.keyboard.press('Enter');
    await editor.locator('a[href^="scratch-note://personal/"]').click({ modifiers: ['Control'] });
    assert.match(await main.locator('.tab.active').innerText(), /Nightly destination/);
    await tab('Nightly destination').click({ button: 'right' });
    await main.getByRole('menuitem', { name: 'Linked from…', exact: true }).click();
    await main.getByRole('dialog', { name: 'Linked from' }).getByRole('button', { name: 'Nightly link source' }).waitFor();
    await main.keyboard.press('Escape');
    console.log('Rich note links open their target and populate the SQLite-backed panel.');

    await create('Unlink test source');
    await main.keyboard.press('End');
    await main.keyboard.press('Enter');
    await palette('insert note link');
    await main.getByPlaceholder('Choose a note to link to…').fill('Nightly destination');
    await main.keyboard.press('Enter');
    const link = editor.locator('a[href^="scratch-note://personal/"]');
    await link.click();
    await main.getByTitle('Link', { exact: true }).click();
    await main.getByRole('button', { name: 'Remove link', exact: true }).click();
    await link.waitFor({ state: 'detached' });
    await editor.getByText('Nightly destination', { exact: true }).waitFor();
    await tab('Nightly destination').click({ button: 'right' });
    await main.getByRole('menuitem', { name: 'Linked from…', exact: true }).click();
    const backlinks = main.getByRole('dialog', { name: 'Linked from' });
    await backlinks.getByRole('button', { name: 'Nightly link source' }).waitFor();
    assert.equal(await backlinks.getByRole('button', { name: 'Unlink test source' }).count(), 0);
    await main.keyboard.press('Escape');
    console.log('Remove link kept the text and cleared its backlink.');

    await main.keyboard.press('Control+p');
    await main.getByRole('button', { name: /^Command palette/ }).click();
    await main.getByPlaceholder('Type a command…').fill('append clipboard');
    await main.getByRole('button', { name: /Append clipboard to a note/ }).waitFor();
    await main.keyboard.press('Escape');

    await main.keyboard.press('Control+Shift+f');
    await main.getByPlaceholder('Search all notes…').fill('Marble.Q4_Report.pdf');
    const result = main.locator('.note-row').filter({ hasText: 'Nightly destination' });
    await result.getByText('attachment', { exact: true }).waitFor();
    await result.click();

    const appendButton = capture.locator('footer').getByRole('button', { name: 'Append to note…', exact: true });
    assert.equal(await appendButton.isDisabled(), true);
    await capture.locator('.ProseMirror').fill('Quick Capture text');
    await appendButton.click();
    await chooseDestination();
    const captureRow = (await invoke('load_index')).find((n) => n.plainText === 'Quick Capture text');
    assert.equal(captureRow.status, 'trashed');
    const target = await destination();
    const append = { sourceId: captureRow.id, destinationId: target.id, libraryId: 'personal' };
    await invoke('append_capture', append);
    assert.equal((await destination()).plainText.match(/Quick Capture text/g).length, 1);
    await assert.rejects(invoke('append_capture', { ...append, libraryId: 'work' }), /library changed/i);

    const queue = join(data, 'clips');
    await mkdir(queue, { recursive: true });
    await main.keyboard.press('Control+p');
    await main.getByPlaceholder('Jump to a note…').waitFor();
    const now = Date.now();
    for (const [i, title, text] of [[0, 'Test web clip', 'A queued web clip'], [1, 'Second web clip', 'Another queued web clip']]) {
      const clip = join(queue, `${now + i}-012345abcdef.json`);
      await writeFile(clip + '.partial', JSON.stringify({
        kind: 'selection', url: 'https://example.com/', title, text, append: true,
      }));
      await rename(clip + '.partial', clip);
    }
    await tab('Second web clip').waitFor();
    assert.equal(await main.getByPlaceholder(/Append to a note in/).count(), 0);
    await main.keyboard.press('Escape');
    await main.locator('.append-source').filter({ hasText: 'Test web clip' }).waitFor();
    await chooseDestination('Second web clip');
    await chooseDestination();
    const saved = await destination();
    for (const text of ['Quick Capture text', 'A queued web clip', 'Another queued web clip']) assert.ok(saved.plainText.includes(text), `Missing ${text}`);
    console.log('Quick Capture appended once. Two web clips waited for the note finder to close and showed their pickers in order.');
  }
  await invoke('plugin:event|emit', { event: 'app-quit', payload: null }).catch(() => {});
} finally {
  await browser.close().catch(() => {});
}
