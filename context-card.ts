// The data rules of the Work Status card.
import type { DiagnosticsResponse } from './shared.js';

export type CardPartId = 'system' | 'history' | 'memories' | 'conversation' | 'tools' | 'other';
/** `share` is the width in the bar, in percent of the context window. null: not drawn. */
export type CardPart = { id: CardPartId; tokens: number | null; share: number | null };
export type CardModel = {
  source: 'live' | 'saved';
  savedAt: string | null;
  stale: boolean;
  noResponse: boolean;
  percent: number | null;
  tokens: number | null;
  parts: CardPart[];
  compactsAt: number | null;
  compactionOff: boolean;
  cacheRate: number | null;
  sections: number | null;
  queued: number | null;
  memories: number | null;
  notes: number | null;
  historian: 'running' | 'idle' | null;
  dreamerRunning: boolean;
  dreamerRanAt: number | null;
};

type Snapshot = DiagnosticsResponse;

const known = (...values: Array<number | null>): number | null =>
  values.every((value) => value !== null) ? values.reduce((sum, value) => sum + value!, 0) : null;

// The bar fills as far as the percentage that Magic Context reports, so the mark of the
// compacting point is on the same scale. Parts that are more than the total are not drawn.
const layOut = (parts: Array<[CardPartId, number | null]>, total: number | null, percent: number | null): CardPart[] => {
  const sum = parts.reduce((all, [, tokens]) => all + (tokens ?? 0), 0);
  const fits = total !== null && total > 0 && sum <= total * 1.01;
  const rest = fits ? Math.max(0, total - sum) : 0;
  const all: Array<[CardPartId, number | null]> = rest > 0 ? [...parts, ['other', rest]] : parts;
  const scale = fits && percent !== null ? percent / Math.max(total, sum) : null;
  return all.map(([id, tokens]) => ({ id, tokens, share: scale === null || tokens === null ? null : tokens * scale }));
};

/** The live values give every count that the card would else take from the Magic Context database. */
const liveCoversCard = (snapshot: Snapshot): boolean => {
  const counts = snapshot.liveSidebar?.counts;
  return !!counts && [counts.compartments, counts.memories, counts.pendingOperations, counts.sessionNotes].every((count) => count !== null);
};

/**
 * A value that is shown is from an earlier read, or the last read failed. An old Magic Context database does
 * not count while the live values cover the card; the Diagnostics tab shows the state of each source.
 */
export const hasOldValues = (snapshot: Snapshot, requestFailed: boolean): boolean => requestFailed
  || snapshot.sources.liveRpc.freshness === 'stale'
  || snapshot.sources.openCodeDatabase.freshness === 'stale'
  || (snapshot.sources.magicContextDatabase.freshness === 'stale' && !liveCoversCard(snapshot));

/** `confirmed` is false while one more read can still make a failed one good: see `read-check.ts`. */
export const contextCard = (snapshot: Snapshot | null, requestFailed: boolean, confirmed = true): CardModel | null => {
  if (!snapshot) return null;
  const live = snapshot.liveSidebar;
  const saved = live ? null : snapshot.savedSidebar ?? null;
  const counts = snapshot.database.magicContext.counts;
  const context = snapshot.database.magicContext.context;
  if (!live && !saved && !context && !counts) return null;

  const usage = live ? live.usage : context;
  // Magic Context reports zero until it has measured a response.
  const noResponse = live ? live.usage.inputTokens === 0 : !saved?.savedAt && !context?.inputTokens;
  const tokens = noResponse ? null : usage?.inputTokens ?? null;
  const percent = noResponse ? null : usage?.usagePercent ?? null;

  let parts: Array<[CardPartId, number | null]>;
  if (noResponse) {
    parts = (['system', 'history', 'memories', 'conversation', 'tools'] as const).map((id) => [id, null]);
  } else if (live) {
    const composition = live.composition;
    parts = [
      ['system', composition.systemPromptTokens],
      ['history', known(composition.compartmentTokens, composition.factTokens)],
      ['memories', composition.memoryTokens],
      ['conversation', composition.conversationTokens],
      ['tools', known(composition.toolCallTokens, composition.toolDefinitionTokens)],
    ];
  } else {
    // The saved conversation holds the history and memory text too, and the saved tools are the calls only.
    parts = [
      ['system', saved?.systemPromptTokens ?? null],
      ['history', null],
      ['memories', null],
      ['conversation', saved?.conversationTokens ?? null],
      ['tools', saved?.toolCallTokens ?? null],
    ];
  }

  const compactionOff = live?.cache.compactionEnabled === false;
  const historianRunning = live ? live.activity.historianRunning : saved?.compartmentInProgress ?? null;
  return {
    source: live ? 'live' : 'saved',
    savedAt: saved?.savedAt ?? null,
    stale: confirmed && hasOldValues(snapshot, requestFailed),
    noResponse,
    percent,
    tokens,
    parts: layOut(parts, tokens, percent),
    compactsAt: compactionOff ? null : live?.cache.thresholdPercent ?? null,
    compactionOff,
    cacheRate: noResponse ? null : snapshot.database.openCode.cacheEvents[0]?.hitRatio ?? null,
    sections: live?.counts.compartments ?? counts?.compartments ?? null,
    queued: live?.counts.pendingOperations ?? counts?.pendingOps ?? null,
    memories: live?.counts.memories ?? counts?.memories ?? null,
    notes: live?.counts.sessionNotes ?? counts?.sessionNotes ?? null,
    historian: historianRunning === null ? null : historianRunning ? 'running' : 'idle',
    dreamerRunning: live?.activity.dreamerRunning === true,
    dreamerRanAt: live
      ? live.activity.lastDreamerRunAt
      : saved?.lastDreamerRunAt ? Date.parse(saved.lastDreamerRunAt) : null,
  };
};
