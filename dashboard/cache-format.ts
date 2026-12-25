// Formats of the Cache view, ported from the Magic Context dashboard v0.20.0 (lib/api.ts,
// lib/cache-format.ts, lib/live-poll.ts and components/CacheDiagnostics).
// MIT License, Copyright (c) 2025 Ufuk Altinok. See THIRD_PARTY_NOTICES.md.

/** `Dec 25 17:20`: short month, day, 24-hour clock. */
export const formatDateTime = (time: number, locale: string): string => {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, '0');
  const month = new Intl.DateTimeFormat(locale, { month: 'short' }).format(date);
  return `${month} ${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const formatTokensShort = (count: number): string => {
  if (count >= 1_000_000) {
    const millions = count / 1_000_000;
    return `${millions >= 10 || Number.isInteger(millions) ? millions.toFixed(0) : millions.toFixed(1)}M`;
  }
  return count >= 1_000 ? `${Math.round(count / 1_000)}k` : `${count}`;
};

const MOST_CARDS = 10;

/** How many session cards share one row. A narrow page shows them all and scrolls sideways. */
export const cardsFitting = (width: number): number => width < 600 ? MOST_CARDS
  : Math.max(1, Math.min(MOST_CARDS, Math.floor((width + 8) / (180 + 8))));
