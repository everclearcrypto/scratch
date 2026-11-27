import { describe, expect, it } from 'vitest';
import { matchCommands, type Command } from './commands';

const c = (label: string, keywords?: string): Command => ({ id: label, label, group: 'G', keywords, run: () => {} });
const cmds = [c('New note'), c('New plain-text note'), c("Open today's scratchpad", 'daily journal'), c('Theme: Nebula', 'appearance'), c('Dark mode')];

describe('command matching', () => {
  it('needs every word and ranks label starts first', () => {
    expect(matchCommands(cmds, 'new').map((x) => x.label)).toEqual(['New note', 'New plain-text note']);
    expect(matchCommands(cmds, 'plain new').map((x) => x.label)).toEqual(['New plain-text note']);
  });

  it('matches synonyms', () => {
    expect(matchCommands(cmds, 'daily')[0].label).toBe("Open today's scratchpad");
    expect(matchCommands(cmds, 'appearance')[0].label).toBe('Theme: Nebula');
  });

  it('ignores accents', () => {
    expect(matchCommands([c('Theme: Rosé Pine')], 'rose pine')).toHaveLength(1);
    expect(matchCommands([c('Theme: Rose')], 'rosé')).toHaveLength(1);
  });

  it('returns everything for an empty query and nothing for nonsense', () => {
    expect(matchCommands(cmds, '  ')).toHaveLength(cmds.length);
    expect(matchCommands(cmds, 'zzz')).toHaveLength(0);
  });
});
