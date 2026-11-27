import { describe, expect, it } from 'vitest';
import { diffLines, diffStats } from './diff';

describe('diffLines', () => {
  it('marks added, removed and unchanged lines', () => {
    const d = diffLines('a\nb\nc', 'a\nB\nc\nd')!;
    expect(d).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'del', text: 'b' },
      { kind: 'add', text: 'B' },
      { kind: 'same', text: 'c' },
      { kind: 'add', text: 'd' },
    ]);
    expect(diffStats(d)).toEqual({ added: 2, removed: 1 });
  });

  it('handles identical and empty texts', () => {
    expect(diffLines('x', 'x')).toEqual([{ kind: 'same', text: 'x' }]);
    expect(diffStats(diffLines('', 'new')!)).toEqual({ added: 1, removed: 1 });
  });
});
