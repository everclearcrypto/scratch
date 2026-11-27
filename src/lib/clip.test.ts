import { describe, expect, it } from 'vitest';
import { cleanClipHtml, clipHtml, clipTitle, type Clip } from './clip';
import { htmlToDoc } from './exporters';
import { docToText } from './convert';

const page = 'https://www.example.com/recipes/chicken';

describe('web clips', () => {
  it('names the note after the page', () => {
    expect(clipTitle({ kind: 'selection', url: page, title: '  Lemon chicken \n| Example ' })).toBe('Lemon chicken | Example');
    expect(clipTitle({ kind: 'selection', url: page })).toBe('example.com');
    expect(clipTitle({ kind: 'image', url: page, title: 'Lemon chicken' })).toBe('Image from Lemon chicken');
    expect(clipTitle({ kind: 'link', url: page, title: 'x'.repeat(150) })).toHaveLength(100);
  });

  it('removes anything active and keeps safe links', () => {
    const html = cleanClipHtml(
      '<p onclick="x()" style="color:red">Hi <a href="javascript:alert(1)">bad</a> <a href="https://ok.test/">ok</a></p><script>alert(1)</script><iframe src="https://x"></iframe><img src="x" onerror="alert(1)">',
      new Map(),
    );
    expect(html).not.toMatch(/onclick|style=|script|iframe|onerror|javascript:/i);
    expect(html).toContain('href="https://ok.test/"');
  });

  it('uses stored images and links the rest', () => {
    const html = cleanClipHtml('<img src="https://cdn.test/a.png" alt="A"><img src="https://cdn.test/b.png" alt="B">', new Map([['https://cdn.test/a.png', 'att:abc.png']]));
    expect(html).toContain('src="att:abc.png"');
    expect(html).toContain('href="https://cdn.test/b.png"');
    expect(html).toContain('[image: B]');
  });

  it('builds a note with the source line, and the editor keeps it', () => {
    const clip: Clip = { kind: 'selection', url: page, title: 'Lemon chicken', html: '<h2>Ingredients</h2><ul><li>2 lemons</li><li>Garlic</li></ul><img src="https://cdn.test/a.png">' };
    const doc = htmlToDoc(clipHtml(clip, new Map([['https://cdn.test/a.png', 'att:abc.png']]), 'November 27, 2026, 3:04 PM'));
    const text = docToText(doc);
    expect(text).toContain('Ingredients');
    expect(text).toContain('2 lemons');
    expect(text).toContain('Clipped from Lemon chicken · November 27, 2026, 3:04 PM');
    expect(JSON.stringify(doc)).toContain('att:abc.png');
    expect(JSON.stringify(doc)).toContain(page);
  });

  it('makes link and plain-text clips', () => {
    const link = docToText(htmlToDoc(clipHtml({ kind: 'link', url: page, title: 'Lemon chicken' }, new Map(), 'today')));
    expect(link).toContain('Lemon chicken');
    expect(link).toContain('example.com · saved today');
    const text = docToText(htmlToDoc(clipHtml({ kind: 'selection', url: page, text: 'line one\nline <two>' }, new Map(), 'now')));
    expect(text).toContain('line <two>');
  });
});
