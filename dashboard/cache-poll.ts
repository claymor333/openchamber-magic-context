// When the visible Cache view reads again, after the Magic Context dashboard v0.20.0
// (lib/live-poll.ts and components/CacheDiagnostics/CacheDiagnostics.tsx).
// MIT License, Copyright (c) 2025 Ufuk Altinok. See THIRD_PARTY_NOTICES.md.

/** Milliseconds between reads of a visible page: each second with the focus, else each ten. */
export const pollInterval = (focused: boolean): number => focused ? 1_000 : 10_000;

/** A selected session that left the list is read again after this time, in milliseconds. */
const UNLISTED = 10_000;

/**
 * Whether to read the selected session's steps again. `activity` names the session, the window and
 * its last activity, and is empty when the list no longer holds the session.
 */
export const eventsDue = ({ loading, hasData, activity, seen, sinceRead }: { loading: boolean; hasData: boolean; activity: string; seen: string; sinceRead: number }): boolean => {
  if (loading) return false;
  if (!hasData) return true;
  return activity ? activity !== seen : sinceRead >= UNLISTED;
};
