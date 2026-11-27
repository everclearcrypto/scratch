import { useStore } from '../state/store';
import { backend } from '../persist/backend';
import { flushAll } from '../persist/autosave';
import { contentToNote } from '../state/store';
import { attachmentsIn } from '../editor/images';
import type { Note } from '../types';
import { buildExport } from './exporters';
import { displayTitle } from './notes';

// "Export all notes as files": a folder anyone can read without Scratch.
//   Scratch export 2026-11-26/
//     Library/<title>.md   Inbox/…   Archive/…   (Trash is skipped)
//     _attachments/<files>
// Rich notes become Markdown with a small front-matter header (tags, dates);
// plain notes keep their text as .txt (or .md for Markdown-mode notes).

const FOLDER: Record<Note['status'], string | null> = { library: 'Library', scratch: 'Inbox', archived: 'Archive', trashed: null };
const ATT = '_attachments';

function yamlString(s: string) {
  return /^[\w .,'()&-]+$/.test(s) ? s : JSON.stringify(s);
}

function frontMatter(n: Note): string {
  const lines = [
    `title: ${yamlString(displayTitle(n))}`,
    n.tags.length ? `tags: [${n.tags.map(yamlString).join(', ')}]` : null,
    `created: ${new Date(n.createdAt).toISOString()}`,
    `updated: ${new Date(n.updatedAt).toISOString()}`,
  ].filter(Boolean);
  return `---\n${lines.join('\n')}\n---\n\n`;
}

/** File name unique within its folder (case-insensitive, like Windows). */
function uniqueName(used: Set<string>, base: string, ext: string): string {
  let name = `${base}.${ext}`;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} (${i}).${ext}`;
  used.add(name.toLowerCase());
  return name;
}

const cleanBase = (s: string) =>
  s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.+$/, '').slice(0, 80) || 'Untitled';

export async function exportAllNotes(onProgress?: (done: number, total: number) => void): Promise<{ root: string; notes: number } | null> {
  const picked = await backend.pickFolder('Choose where to put the export');
  if (!picked) return null;
  await flushAll();
  const d = new Date();
  const p2 = (n: number) => String(n).padStart(2, '0');
  const folderName = `Scratch export ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}${p2(d.getMinutes())}`;
  // Create the export folder by writing its README first.
  const notes = Object.values(useStore.getState().notes).filter((n) => FOLDER[n.status]);
  const readme = `Exported from Scratch on ${d.toLocaleString()}.\n\nLibrary = saved notes, Inbox = scratchpads, Archive = archived notes.\nImages and attachments are in ${ATT}/ and are linked from the notes.\n`;
  const root = picked.replace(/[\\/]+$/, '');
  await backend.writeExport(root, [{ path: `${folderName}/README.txt`, content: readme }]);
  const base = `${root}\\${folderName}`;

  const used = new Map<string, Set<string>>();
  const allAttachments = new Set<string>();
  const BATCH = 100;
  let done = 0;
  for (let i = 0; i < notes.length; i += BATCH) {
    const batch = notes.slice(i, i + BATCH);
    const missing = batch.filter((n) => !n.loaded).map((n) => n.id);
    const contents = missing.length ? await backend.loadContents(missing) : {};
    const files = batch.map((n0) => {
      const n: Note = n0.loaded || contents[n0.id] === undefined ? n0 : { ...n0, ...contentToNote(n0.format, contents[n0.id]), plain: n0.plain, loaded: true };
      const folder = FOLDER[n.status]!;
      if (!used.has(folder)) used.set(folder, new Set());
      const out = buildExport(n);
      let path: string;
      let content: string;
      if (n.format === 'plain') {
        const ext = n.syntax === 'markdown' ? 'md' : 'txt';
        path = `${folder}/${uniqueName(used.get(folder)!, cleanBase(displayTitle(n)), ext)}`;
        content = n.plain;
      } else {
        path = `${folder}/${uniqueName(used.get(folder)!, cleanBase(displayTitle(n)), 'md')}`;
        attachmentsIn(n.rich).forEach((a) => allAttachments.add(a));
        content = frontMatter(n) + out.md.replace(/att:([0-9a-f]{64}\.[a-z0-9]{1,10})/g, `../${ATT}/$1`);
      }
      return { path, content };
    });
    await backend.writeExport(base, files);
    done += batch.length;
    onProgress?.(done, notes.length);
  }
  if (allAttachments.size) await backend.exportAttachments(base, ATT, [...allAttachments]);
  return { root: base, notes: notes.length };
}
