import { expect, it, vi } from 'vitest';
import { useStore } from '../state/store';
import { newNoteFromClipboard } from './daily';

const mocks = vi.hoisted(() => ({
  invoke: vi.fn().mockResolvedValue({ text: 'Synthetic clipboard fixture', image: null }),
  paste: vi.fn(),
  requestDestination: vi.fn(),
}));
vi.mock('./platform', () => ({ isTauri: true }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('./captureAppend', () => ({ requestCaptureDestination: mocks.requestDestination }));
vi.mock('../editor/editorRegistry', () => ({
  flushEditors: vi.fn(),
  getFindTarget: vi.fn(),
  useEditors: {
    getState: () => ({ map: new Proxy({}, { get: () => ({ view: { pasteText: mocks.paste } }) }) }),
  },
}));

it('uses a captured clipboard draft to choose an append destination', async () => {
  await newNoteFromClipboard(true);
  expect(mocks.invoke).toHaveBeenCalledOnce();
  expect(mocks.invoke).toHaveBeenCalledWith('read_clipboard');
  expect(mocks.paste).toHaveBeenCalledWith('Synthetic clipboard fixture');
  expect(mocks.requestDestination).toHaveBeenCalledWith(useStore.getState().activeId);
});
