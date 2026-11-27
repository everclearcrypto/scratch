import type { JSONContent } from '@tiptap/react';
import type { Note, NoteFormat, TabColor } from '../types';
import { newId } from '../lib/notes';

// Design-preview content only. Held in memory, never written anywhere.
// Removed once real persistence lands.

const t = (text: string, marks?: string[]): JSONContent =>
  marks ? { type: 'text', text, marks: marks.map((type) => ({ type })) } : { type: 'text', text };
const p = (...content: (string | JSONContent)[]): JSONContent => ({
  type: 'paragraph',
  content: content.length ? content.map((c) => (typeof c === 'string' ? t(c) : c)) : undefined,
});
const h = (level: number, text: string): JSONContent => ({ type: 'heading', attrs: { level }, content: [t(text)] });
const ul = (...items: string[]): JSONContent => ({
  type: 'bulletList',
  content: items.map((i) => ({ type: 'listItem', content: [p(i)] })),
});
const tasks = (...items: [boolean, string][]): JSONContent => ({
  type: 'taskList',
  content: items.map(([checked, text]) => ({ type: 'taskItem', attrs: { checked }, content: [p(text)] })),
});
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

function textOf(node: JSONContent): string {
  if (node.type === 'text') return node.text ?? '';
  const inner = (node.content ?? []).map(textOf);
  const block = ['doc', 'bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem', 'blockquote'];
  return block.includes(node.type ?? '') ? inner.join('\n') : inner.join('');
}

function note(
  title: string | null,
  body: JSONContent | string,
  opts: { color?: TabColor; pinned?: boolean; format?: NoteFormat; status?: Note['status']; tags?: string[] } = {},
): Note {
  const now = Date.now();
  const rich = typeof body === 'string' ? null : body;
  return {
    id: newId(),
    title,
    untitledNumber: 1,
    format: opts.format ?? (rich ? 'rich' : 'plain'),
    rich,
    plain: rich ? textOf(rich) : (body as string),
    status: opts.status ?? 'scratch',
    tags: opts.tags ?? [],
    pinned: opts.pinned ?? false,
    color: opts.color ?? null,
    createdAt: now,
    updatedAt: now,
    openedAt: now,
    trashedAt: null,
    prevStatus: null,
    loaded: true,
  };
}

export function previewNotes(): Note[] {
  return [
    note(
      'Meal ideas',
      doc(
        p('Chicken teriyaki'),
        p('Alice Springs chicken'),
        p('Roasted autumn medley'),
        p('Actual lemon, parsley, garlic cracked red pepper chicken'),
        p('Sausage sub'),
        p(),
        h(3, 'This week'),
        tasks([true, 'Order groceries Sunday'], [false, 'Try the sheet-pan salmon recipe'], [false, 'Prep lunches']),
      ),
      { pinned: true, color: 'green', status: 'library', tags: ['Food', 'Health'] },
    ),
    note(
      null,
      doc(
        h(2, 'Monthly check-in · Bright Smile Dental'),
        p(t('Attendees', ['bold']), ' — Dr. Lee, front desk, me'),
        ul(
          'Wins: new-patient calls up after the spring promo',
          'Ads still running? Confirm budget before the 1st',
          'Send client the onboarding link',
        ),
        tasks([false, 'Reach out in 2 weeks to schedule next meeting'], [false, 'Ask for a 5★ Google review']),
        { type: 'blockquote', content: [p('“Can we push the whitening special into December?”')] },
      ),
      { color: 'blue' },
    ),
    note(
      'Dye set — Moonlit',
      doc(
        p(t('Body', ['bold']), '   #2B2D42'),
        p(t('Trim', ['bold']), '   #8D99AE'),
        p(t('Accent', ['bold']), '   #EF6FBF'),
        p(t('Boots', ['bold']), '   #EDF2F4'),
        p(),
        p('Same trim on the casual set → ', t('#8D99AE', ['code'])),
      ),
      { color: 'pink', status: 'library', tags: ['FFXIV', 'Dyes'] },
    ),
    note(
      null,
      doc(
        tasks(
          [false, 'Laundry'],
          [false, 'Email client re: invoice'],
          [true, 'Get back to Kai on Discord'],
          [false, 'Check that the refund went through'],
        ),
      ),
    ),
    note(
      'Prompt draft',
      `You are helping me plan a desktop app called Scratch.

Constraints:
- Windows first, local-first
- Autosave everything
- Never require a decision to start typing

Return a phased plan.`,
      { format: 'plain', color: 'violet' },
    ),
    note(
      'Cancellations',
      doc(
        h(3, 'Cancellations'),
        p('All cancellations besides websites require ', t('30 days notice', ['bold']), ', via email from client.'),
        p(),
        p('Check billing dates for services, respond and let them know it will be cancelled 30 days later and there will be a prorated bill. ', t('Actually do the math', ['italic']), ' and type in the proration amount.'),
      ),
      { status: 'library', tags: ['Work', 'Reference'] },
    ),
  ];
}
