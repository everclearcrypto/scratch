export type DiffLine = { kind: 'same' | 'add' | 'del'; text: string };

/** Above this many line pairs, skip the comparison rather than freeze the UI. */
const MAX_CELLS = 6_000_000;

/**
 * Line-level diff (longest common subsequence). `a` is the older text, `b` the
 * newer one: 'del' lines exist only in `a`, 'add' lines only in `b`.
 * Returns null when the texts are too large to compare quickly.
 */
export function diffLines(a: string, b: string): DiffLine[] | null {
  const A = a.split('\n');
  const B = b.split('\n');
  // Trim the common head and tail first; most edits are local.
  let start = 0;
  while (start < A.length && start < B.length && A[start] === B[start]) start++;
  let endA = A.length;
  let endB = B.length;
  while (endA > start && endB > start && A[endA - 1] === B[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = A.slice(start, endA);
  const midB = B.slice(start, endB);
  const n = midA.length;
  const m = midB.length;
  if (n * m > MAX_CELLS) return null;

  // lcs[i][j] = LCS length of midA[i..] and midB[j..], stored flat.
  const w = m + 1;
  const lcs = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] = midA[i] === midB[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
    }
  }

  const out: DiffLine[] = A.slice(0, start).map((text) => ({ kind: 'same', text }));
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      out.push({ kind: 'same', text: midA[i] });
      i++;
      j++;
    } else if (lcs[(i + 1) * w + j] >= lcs[i * w + j + 1]) {
      out.push({ kind: 'del', text: midA[i++] });
    } else {
      out.push({ kind: 'add', text: midB[j++] });
    }
  }
  while (i < n) out.push({ kind: 'del', text: midA[i++] });
  while (j < m) out.push({ kind: 'add', text: midB[j++] });
  out.push(...A.slice(endA).map((text) => ({ kind: 'same' as const, text })));
  return out;
}

export function diffStats(lines: DiffLine[]) {
  return {
    added: lines.filter((l) => l.kind === 'add').length,
    removed: lines.filter((l) => l.kind === 'del').length,
  };
}
