import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReleaseNotes } from './UpdateDialog';

describe('release notes', () => {
  it('renders the CHANGELOG section as paragraphs and bullets', () => {
    const html = renderToStaticMarkup(
      <ReleaseNotes text={'In-app updates.\n\n- **Bold** thing with *italic* and `code`\n- Second\n\nAfter.'} />,
    );
    expect(html).toBe(
      '<div class="release-notes"><p>In-app updates.</p><ul><li><strong>Bold</strong> thing with <em>italic</em> and code</li><li>Second</li></ul><p>After.</p></div>',
    );
  });

  it('leaves lone asterisks alone', () => {
    expect(renderToStaticMarkup(<ReleaseNotes text="5 * 3 = 15" />)).toContain('5 * 3 = 15');
  });
});
