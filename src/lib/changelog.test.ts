import { describe, expect, it } from 'vitest';
import changelogMd from '../../CHANGELOG.md?raw';
import packageJson from '../../package.json?raw';
import { friendlyDate, parseChangelog } from './changelog';

describe('changelog', () => {
  it('splits versions, dates and notes', () => {
    const r = parseChangelog('# Changelog\n\n## 0.10.2 — 2026-11-27\n\n- One\n- Two\n## 0.10.1 - 2026-11-26\n\nIntro.\n\n- Three\n');
    expect(r.map((x) => x.version)).toEqual(['0.10.2', '0.10.1']);
    expect(r[0]).toEqual({ version: '0.10.2', date: '2026-11-27', notes: '- One\n- Two' });
    expect(r[1].notes).toBe('Intro.\n\n- Three');
  });

  it('reads the real CHANGELOG, newest first, with the app version on top', () => {
    const r = parseChangelog(changelogMd);
    const pkg = JSON.parse(packageJson);
    expect(r.length).toBeGreaterThan(10);
    expect(r[0].version).toBe(pkg.version);
    expect(r.every((x) => x.notes.length > 0)).toBe(true);
  });

  it('formats dates', () => {
    expect(friendlyDate('2026-11-27')).toMatch(/2026/);
    expect(friendlyDate(null)).toBe('');
    expect(friendlyDate('soon')).toBe('soon');
  });
});
