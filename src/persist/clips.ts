// Web clips arrive in <data>/clips/ (written by scratch.exe when a browser
// extension calls it). Each is saved before showing any requested destination picker. The queue
// file is removed only after the note has been saved; the note id comes from the
// file name, so a crash in between can't create a duplicate.
import { isTauri } from '../lib/platform';
import { clipHtml, clipTitle, type Clip } from '../lib/clip';
import { htmlToDoc } from '../lib/exporters';
import { docToText } from '../lib/convert';
import { storeImage } from '../editor/images';
import { formatDate, formatTime } from '../lib/time';
import { useSettings } from '../state/settings';
import { useStore } from '../state/store';
import type { Note } from '../types';
import { flushRequired } from './autosave';
import { requestCaptureDestination } from '../lib/captureAppend';

interface Queued {
  id: string;
  clip: Clip;
}

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif']);
const MAX_IMAGE = 25 * 1024 * 1024;

async function invoke<T>(cmd: string, args?: Record<string, unknown>) {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(cmd, args);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Store the images the extension sent; returns page src -> `att:` src. */
async function storeClipImages(clip: Clip): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const img of clip.images ?? []) {
    try {
      if (!IMAGE_TYPES.has(img.mime) || typeof img.data !== 'string' || map.has(img.src)) continue;
      const bytes = base64ToBytes(img.data);
      if (!bytes.length || bytes.length > MAX_IMAGE) continue;
      map.set(img.src, await storeImage(new Blob([bytes], { type: img.mime })));
    } catch {
      // A broken image becomes a link to the original instead.
    }
  }
  return map;
}

export async function clipToNote(id: string, clip: Clip): Promise<Note> {
  const images = await storeClipImages(clip);
  const at = new Date(typeof clip.clippedAt === 'number' ? clip.clippedAt : Date.now());
  const s = useSettings.getState();
  const rich = htmlToDoc(clipHtml(clip, images, `${formatDate(at, s.dateFormat)}, ${formatTime(at, s.timeFormat)}`));
  const now = Date.now();
  return {
    id,
    title: clipTitle(clip),
    untitledNumber: 1,
    format: 'rich',
    rich,
    plain: docToText(rich),
    status: 'scratch',
    tags: [],
    pinned: false,
    color: null,
    createdAt: now,
    updatedAt: now,
    openedAt: now,
    trashedAt: null,
    prevStatus: null,
    loaded: true,
  };
}

let busy = false;

async function importWaiting() {
  if (busy) return;
  busy = true;
  try {
    const queued = await invoke<Queued[]>('take_clips');
    if (!queued.length) return;
    const done: string[] = [];
    const append: string[] = [];
    for (const q of queued) {
      const noteId = `clip-${q.id.replace(/\.json$/, '')}`;
      try {
        // Already imported (e.g. Scratch stopped before the file was removed).
        if (!useStore.getState().notes[noteId]) useStore.getState().insertNote(await clipToNote(noteId, q.clip), false);
        if (q.clip.append === true && useStore.getState().notes[noteId]?.status === 'scratch') append.push(noteId);
        done.push(q.id);
      } catch (e) {
        console.error('web clip', q.id, e);
      }
    }
    await flushRequired();
    await invoke('ack_clips', { ids: done });
    if (append.length) {
      for (const id of append) requestCaptureDestination(id);
      await invoke('show_main_window');
    }
  } catch (error) {
    // Leave queue entries in place when a clip has yet to be saved.
    console.error('web clip import', error);
  } finally {
    busy = false;
  }
}

/** Main window only: import clips now and whenever more arrive. */
export async function startClips() {
  if (!isTauri) return;
  const { listen } = await import('@tauri-apps/api/event');
  await listen('clips-pending', () => void importWaiting());
  void importWaiting();
}
