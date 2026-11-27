import { describe, expect, it } from 'vitest';
import { dailyHeading, dayKey, formatDate, formatTime, timestamp } from './time';

const d = new Date(2026, 10, 26, 14, 34); // Nov 26 2026, 2:34 PM local
const morning = new Date(2026, 0, 5, 0, 7);

describe('timestamps', () => {
  it('formats dates in every style the spec lists', () => {
    expect(formatDate(d, 'long')).toBe('November 26, 2026');
    expect(formatDate(d, 'iso')).toBe('2026-11-26');
    expect(formatDate(d, 'us')).toBe('11/26/2026');
    expect(formatDate(d, 'weekday')).toBe('Thu, Nov 26');
  });

  it('formats 12 and 24 hour times', () => {
    expect(formatTime(d, '12')).toBe('2:34 PM');
    expect(formatTime(d, '24')).toBe('14:34');
    expect(formatTime(morning, '12')).toBe('12:07 AM');
    expect(formatTime(morning, '24')).toBe('00:07');
  });

  it('combines date and time', () => {
    expect(timestamp('both', d, 'iso', '24')).toBe('2026-11-26 14:34');
  });

  it('keys and titles daily notes by local day', () => {
    expect(dayKey(morning)).toBe('2026-01-05');
    expect(dailyHeading(d)).toBe('Thursday, November 26, 2026');
  });
});
