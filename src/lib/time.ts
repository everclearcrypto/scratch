export type DateFormat = 'long' | 'iso' | 'us' | 'weekday';
export type TimeFormat = '12' | '24';

const pad = (n: number) => String(n).padStart(2, '0');

export function formatDate(d: Date, f: DateFormat): string {
  switch (f) {
    case 'iso':
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    case 'us':
      return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
    case 'weekday':
      return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
    default:
      return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  }
}

export function formatTime(d: Date, f: TimeFormat): string {
  if (f === '24') return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const h = d.getHours() % 12 || 12;
  return `${h}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
}

export function timestamp(kind: 'date' | 'time' | 'both', d: Date, df: DateFormat, tf: TimeFormat): string {
  if (kind === 'date') return formatDate(d, df);
  if (kind === 'time') return formatTime(d, tf);
  return `${formatDate(d, df)} ${formatTime(d, tf)}`;
}

/** Local calendar day, used to find today's scratchpad. */
export function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Heading for a daily note: "Wednesday, November 26, 2026". */
export function dailyHeading(d = new Date()): string {
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}
