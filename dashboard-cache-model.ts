// Pure rules of the Cache view, used by the service for the card figures and by the page for the
// turn list and timeline. They follow the Magic Context dashboard v0.21.7.
// MIT License, Copyright (c) 2025 Ufuk Altinok. See THIRD_PARTY_NOTICES.md.
import type { CacheEvent, Severity } from './dashboard-shared.js';

export const prompt = (event: Pick<CacheEvent, 'input' | 'read' | 'write'>): number => event.input + event.read + event.write;

export const isBust = (severity: Severity): boolean => severity === 'bust' || severity === 'full_bust';

export const cardSummary = (events: CacheEvent[]) => {
  let read = 0;
  let total = 0;
  for (const event of events) {
    read += event.read;
    total += prompt(event);
  }
  const busts = events.filter((event) => isBust(event.severity)).length;
  if (!events.some((event) => event.read > 0)) return { events: events.length, busts, ratio: null, neutral: true };
  // A cold first turn had nothing to read, so its share is no verdict.
  const neutral = new Set(events.map((event) => event.turn)).size === 1 && events.some((event) => event.severity === 'info');
  return { events: events.length, busts, ratio: read / total, neutral };
};

const RANK: Record<Severity, number> = { full_bust: 6, bust: 5, warning: 3, stable: 2, info: 1, unknown: 0 };

export type Turn = { id: string; events: CacheEvent[]; worst: CacheEvent };

/** Turns in the order of their first step. Among equally severe steps the newest names the cause. */
export const groupTurns = (events: CacheEvent[]): Turn[] => {
  const turns = new Map<string, Turn>();
  for (const event of events) {
    const turn = turns.get(event.turn);
    if (!turn) {
      turns.set(event.turn, { id: event.turn, events: [event], worst: event });
      continue;
    }
    turn.events.push(event);
    if (RANK[event.severity] >= RANK[turn.worst.severity]) turn.worst = event;
  }
  return [...turns.values()];
};

/** Rounds up to a readable axis top: 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 or 10 times a power of ten. */
export const niceCeil = (value: number): number => {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((factor) => factor * magnitude >= value) ?? 10;
  return step * magnitude;
};

/** The axis covers the largest prompt. It becomes the context window when prompts come close to it. */
export const timelineAxis = (events: CacheEvent[], limit: number): { max: number; windowInRange: boolean } => {
  const ranged = niceCeil(events.reduce((largest, event) => Math.max(largest, prompt(event)), 0) * 1.15);
  return limit > 0 && ranged >= limit * 0.75 ? { max: limit, windowInRange: true } : { max: ranged, windowInRange: false };
};

/** Consecutive steps with the same context window share one axis. */
export const segments = (events: CacheEvent[]) => {
  const groups: CacheEvent[][] = [];
  for (const event of events) {
    const last = groups.at(-1);
    if (last && last[0]!.limit === event.limit) last.push(event);
    else groups.push([event]);
  }
  return groups.map((group) => ({ limit: group[0]!.limit, events: group, axis: timelineAxis(group, group[0]!.limit) }));
};

/** Bar height as a share of the axis, and the cached share of the bar, in percent. */
export const barHeights = (event: CacheEvent, axisMax: number): { outer: number; cached: number } => {
  const total = prompt(event);
  return {
    outer: Math.min(100, Math.max(2, (total / axisMax) * 100)),
    cached: total > 0 ? Math.min(100, (event.read / total) * 100) : 0,
  };
};

/** How full the window was at the newest step with a recorded window. */
export const contextFill = (events: CacheEvent[]): { prompt: number; limit: number; ratio: number } | null => {
  const latest = [...events].reverse().find((event) => event.limit > 0 && !event.estimated);
  return latest ? { prompt: prompt(latest), limit: latest.limit, ratio: prompt(latest) / latest.limit } : null;
};

/** The newest model, and the other models the loaded steps used. */
export const modelSummary = (events: CacheEvent[]): { model: string; provider: string | null; others: number; all: string[] } | null => {
  const newestFirst = [...events].reverse().filter((event) => event.model);
  const latest = newestFirst[0];
  if (!latest?.model) return null;
  const all = [...new Set(newestFirst.map((event) => event.provider ? `${event.provider}/${event.model}` : event.model!))];
  return { model: latest.model, provider: latest.provider, others: all.length - 1, all };
};
