import { describe, expect, it } from 'vitest';
import { fillDoc, fillText } from './templates';

const d = new Date(2026, 10, 26, 14, 5);

describe('template placeholders', () => {
  it('fills date, time and weekday in text', () => {
    expect(fillText('Check-in {{date}} at {{ time }} ({{weekday}})', d, 'iso', '24')).toBe('Check-in 2026-11-26 at 14:05 (Thursday)');
    expect(fillText('no placeholders', d, 'long', '12')).toBe('no placeholders');
  });

  it('fills every text node of a document without touching structure', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Meeting {{date}}' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'At {{time}}' }] }] }] },
      ],
    };
    const out = fillDoc(doc, d, 'long', '12');
    expect(out.content?.[0].content?.[0].text).toBe('Meeting November 26, 2026');
    expect(out.content?.[1].content?.[0].content?.[0].content?.[0].text).toBe('At 2:05 PM');
    expect(out.content?.[0].attrs).toEqual({ level: 2 });
    expect(JSON.stringify(doc)).toContain('Meeting {{date}}'); // original untouched
  });
});
