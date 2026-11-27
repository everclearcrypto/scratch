// CHANGELOG.md is bundled into the app (see components/ChangelogDialog.tsx) so
// "What's new" works offline and always matches the installed version.

export interface Release {
  version: string;
  date: string | null;
  /** Markdown body: paragraphs and "- " bullets (rendered by ReleaseNotes). */
  notes: string;
}

/** "## 0.10.2 — 2026-11-27" sections, newest first as written. */
export function parseChangelog(md: string): Release[] {
  const out: Release[] = [];
  const parts = md.replace(/\r\n/g, '\n').split(/^## /m).slice(1);
  for (const part of parts) {
    const nl = part.indexOf('\n');
    const head = (nl < 0 ? part : part.slice(0, nl)).trim();
    const m = /^(\d+\.\d+\.\d+)\s*(?:[—–-]\s*(.+))?$/.exec(head);
    if (!m) continue;
    out.push({ version: m[1], date: m[2]?.trim() ?? null, notes: nl < 0 ? '' : part.slice(nl + 1).trim() });
  }
  return out;
}

/** "2026-11-27" → "Nov 27, 2026" (left alone if it isn't a date). */
export function friendlyDate(d: string | null): string {
  if (!d) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return d;
  return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
