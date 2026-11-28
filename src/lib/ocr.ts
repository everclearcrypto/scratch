import { invoke } from '@tauri-apps/api/core';

export interface OcrLanguage {
  code: string;
  name: string;
  installed: boolean;
  downloadBytes: number;
}

export interface OcrImage {
  file: string;
  libraryId: string;
}

export const listOcrLanguages = () => invoke<OcrLanguage[]>('ocr_languages');
export const installOcr = (language: string) => invoke<OcrLanguage[]>('install_ocr', { language });
export const removeOcr = (language: string) => invoke<OcrLanguage[]>('remove_ocr', { language });
export const ocrDownloadSize = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;

async function prepareImage(bytes: ArrayBuffer) {
  const bitmap = await createImageBitmap(new Blob([bytes]));
  try {
    const scale = Math.min(1, 3600 / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not prepare this image.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  } finally {
    bitmap.close();
  }
}

type WorkerMessage = { jobId: number; status: 'resolve' | 'reject' | 'progress'; data: unknown };

/** The pinned Tesseract.js worker accepts these jobs in order. A single worker is
 * owned by this scan and terminates on completion, cancellation, or error. */
export async function extractImageText(source: OcrImage, language: string, cancel: AbortSignal): Promise<string> {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(90_000)]);
  const [engine, model, image] = await Promise.all([
    invoke<ArrayBuffer>('read_ocr_asset', { asset: 'engine' }),
    invoke<ArrayBuffer>('read_ocr_asset', { asset: language }),
    invoke<ArrayBuffer>('read_ocr_image', { ...source }).then(prepareImage),
  ]);
  signal.throwIfAborted();
  const url = URL.createObjectURL(new Blob([engine], { type: 'text/javascript' }));
  let worker: Worker | undefined;
  try {
    const scanner = worker = new Worker(url);
    let step = 0;
    const run = <T>(action: string, payload: object, transfer: Transferable[] = []) => new Promise<T>((resolve, reject) => {
      signal.throwIfAborted();
      const jobId = ++step;
      const clear = () => {
        signal.removeEventListener('abort', aborted);
        scanner.onmessage = null;
        scanner.onerror = null;
        scanner.onmessageerror = null;
      };
      const fail = (error: unknown) => { clear(); reject(error); };
      const aborted = () => fail(signal.reason);
      signal.addEventListener('abort', aborted, { once: true });
      scanner.onerror = (event) => fail(new Error(event.message || 'The OCR worker failed to start.'));
      scanner.onmessageerror = () => fail(new Error('The OCR worker returned an unreadable response.'));
      scanner.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
        if (data.jobId !== jobId || data.status === 'progress') return;
        if (data.status === 'reject') fail(new Error(String(data.data)));
        else { clear(); resolve(data.data as T); }
      };
      try {
        scanner.postMessage({ workerId: 'scratch-ocr', jobId, action, payload }, transfer);
      } catch (error) {
        fail(error);
      }
    });
    await run('load', { options: { lstmOnly: true } });
    await run('loadLanguage', {
      langs: [{ code: language, data: new Uint8Array(model) }],
      options: { cacheMethod: 'none', gzip: false, lstmOnly: true },
    }, [model]);
    await run('initialize', { langs: language, oem: 1, config: {} });
    const { text } = await run<{ text: string }>('recognize', { image, options: {}, output: { text: true } }, [image.buffer]);
    return text.trim();
  } finally {
    worker?.terminate();
    URL.revokeObjectURL(url);
  }
}
