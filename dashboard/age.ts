// Ages as the dashboard writes them (lib/api.ts, formatRelativeTime): whole units, rounded down, in the
// largest one. The dashboard is English only, so the other locales take their words from Intl.
import type { Locale } from '../command-view.js';

const UNITS = [['day', 'd', 86_400], ['hour', 'h', 3_600], ['minute', 'm', 60], ['second', 's', 1]] as const;

export const age = (value: string | null, locale: Locale, now = Date.now()): string => {
  const elapsed = value ? (now - Date.parse(value)) / 1_000 : Number.NaN;
  if (!Number.isFinite(elapsed)) return '—';
  const [unit, letter, size] = UNITS.find(([, , most]) => Math.abs(elapsed) >= most) ?? UNITS[3];
  const count = Math.floor(Math.abs(elapsed) / size);
  const past = elapsed >= 0;
  const yesterday = past && unit === 'day' && count === 1;
  if (locale !== 'en') {
    return new Intl.RelativeTimeFormat(locale, { style: 'narrow', numeric: yesterday ? 'auto' : 'always' }).format(past && count ? -count : count, unit);
  }
  if (yesterday) return 'yesterday';
  return past ? `${count}${letter} ago` : `in ${count}${letter}`;
};
