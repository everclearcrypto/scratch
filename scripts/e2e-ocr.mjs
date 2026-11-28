// OCR install, recognition, integrity, and removal in a fresh desktop library.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const data = process.env.SCRATCH_DATA_DIR;
assert.ok(data, 'Set SCRATCH_DATA_DIR to a fresh test directory');
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
let main;
let capture;
try {
  for (let attempt = 0; attempt < 50 && (!main || !capture); attempt++) {
    for (const page of browser.contexts()[0].pages()) {
      const label = await page.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label).catch(() => null);
      if (label === 'main') main = page;
      if (label === 'capture') capture = page;
    }
    if (!main || !capture) await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(main && capture, 'Scratch windows did not start');
  await main.locator('.app').waitFor();
  await capture.locator('.ProseMirror').waitFor();
  const invoke = (command, args) => main.evaluate(([cmd, payload]) => window.__TAURI_INTERNALS__.invoke(cmd, payload), [command, args]);
  await assert.rejects(invoke('read_ocr_asset', { asset: 'engine' }));
  await assert.rejects(invoke('install_ocr', { language: '../eng' }), /Unknown OCR language/);

  const systemSettings = async () => {
    await main.keyboard.press('Control+,');
    await main.locator('.drawer-tabs').getByRole('button', { name: 'System', exact: true }).click();
  };
  await systemSettings();
  await main.getByRole('button', { name: 'Install OCR', exact: true }).click();
  await main.getByRole('button', { name: 'Remove language', exact: true }).waitFor({ timeout: 150_000 });
  assert.ok((await invoke('ocr_languages')).find((language) => language.code === 'eng').installed);
  await main.keyboard.press('Escape');
  await main.getByRole('button', { name: 'Remove language', exact: true }).waitFor({ state: 'detached' });

  await main.keyboard.press('Control+n');
  const editor = main.locator('.pane:not([hidden]) .ProseMirror');
  await editor.evaluate(async (element) => {
    const canvas = new OffscreenCanvas(1150, 205);
    const context = canvas.getContext('2d');
    context.fillStyle = 'white';
    context.fillRect(0, 0, 1150, 205);
    context.fillStyle = 'black';
    context.font = 'bold 72px Arial';
    context.fillText('LOCAL OCR WORKS', 40, 132);
    const image = new File([await canvas.convertToBlob()], 'ocr-fixture.png', { type: 'image/png' });
    const clipboardData = new DataTransfer();
    clipboardData.items.add(image);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  });

  const openOcr = async () => {
    await editor.locator('img').click({ button: 'right' });
    await main.getByRole('menuitem', { name: 'Extract text…', exact: true }).click();
    return main.getByRole('dialog', { name: 'Extract text from image' });
  };
  const dialog = await openOcr();
  const result = dialog.getByRole('textbox', { name: 'Extracted text' });
  const failure = dialog.getByRole('alert');
  await result.or(failure).waitFor({ timeout: 100_000 });
  if (await failure.count()) throw new Error(await failure.textContent());
  assert.match(await result.inputValue(), /LOCAL OCR WORKS/);
  await main.screenshot({ path: join(data, 'ocr-result.png') });
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  assert.equal(main.workers().length, 0, 'The OCR worker should exit after the scan');

  await writeFile(join(data, 'ocr', 'tesseract-6', 'eng.traineddata'), Buffer.alloc(4_113_088));
  await assert.rejects(invoke('read_ocr_asset', { asset: 'eng' }), /failed its integrity check/);
  await invoke('install_ocr', { language: 'eng' });
  await systemSettings();
  await main.getByRole('button', { name: 'Remove language', exact: true }).click();
  await main.getByRole('button', { name: 'Install OCR', exact: true }).waitFor();
  await assert.rejects(invoke('read_ocr_asset', { asset: 'engine' }));
  console.log('Installed OCR from Settings, read the test image, rejected and repaired a corrupted model, and removed the optional engine.');
} finally {
  await main?.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:event|emit', { event: 'app-quit', payload: null })).catch(() => {});
  await browser.close().catch(() => {});
}
