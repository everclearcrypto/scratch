import { isTauri } from '../lib/platform';

export interface CaptureFlushResult {
  requestId: string;
  ok: boolean;
}

/** The capture editor owns its own pending writes. Wait for its response before exiting. */
export async function flushCapture() {
  if (!isTauri) return;
  const { emitTo, listen } = await import('@tauri-apps/api/event');
  const requestId = crypto.randomUUID();
  let timer: number | undefined;
  let resolveResult: (ok: boolean) => void = () => {};
  const result = new Promise<boolean>((resolve) => { resolveResult = resolve; });
  const unlisten = await listen<CaptureFlushResult>('capture-flush-result', ({ payload }) => {
    if (payload.requestId === requestId) resolveResult(payload.ok);
  });
  try {
    timer = window.setTimeout(() => resolveResult(false), 5000);
    await emitTo('capture', 'flush-now', { requestId });
    if (!(await result)) throw new Error('Quick Capture has not confirmed its save. Open Quick Capture and check the draft.');
  } finally {
    window.clearTimeout(timer);
    unlisten();
  }
}
