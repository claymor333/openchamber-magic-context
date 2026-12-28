// Keeps the last good values of a session when a later snapshot could not read them. Shared by the panel and Work Status.
import type { DiagnosticsResponse, LiveSidebar, ProviderStatus } from './shared.js';

export const ageSince = (observedAt: string | null): number | null => {
  if (!observedAt) return null;
  const timestamp = Date.parse(observedAt);
  return Number.isFinite(timestamp) ? Math.max(0, Date.now() - timestamp) : null;
};

const staleStatus = (next: ProviderStatus, previous: ProviderStatus): ProviderStatus => ({
  ...next,
  observedAt: previous.observedAt,
  freshness: 'stale' as const,
  ageMs: ageSince(previous.observedAt),
});

const preserveNullValues = <T extends object>(current: T, previous: T): T => {
  const merged = { ...current } as Record<string, unknown>;
  const oldValues = previous as Record<string, unknown>;
  for (const key of Object.keys(merged)) {
    if (merged[key] === null && oldValues[key] !== null && oldValues[key] !== undefined) merged[key] = oldValues[key];
  }
  return merged as T;
};

const hasPreservedValue = (current: object, previous: object): boolean => {
  const fresh = current as Record<string, unknown>;
  const old = previous as Record<string, unknown>;
  return Object.keys(fresh).some((key) => fresh[key] === null && old[key] !== null && old[key] !== undefined);
};

const capabilityIsPartial = (source: ProviderStatus, id: ProviderStatus['capabilities'][number]['id']): boolean =>
  source.capabilities.some((capability) => capability.id === id && capability.state !== 'available');

export const mergeSnapshot = (previous: DiagnosticsResponse | null, next: DiagnosticsResponse): DiagnosticsResponse => {
  if (!previous || previous.sessionId !== next.sessionId) return next;
  const merged: DiagnosticsResponse = { ...next, sources: { ...next.sources }, database: { ...next.database } };
  let liveUsedPrevious = false;
  if (!next.liveSidebar && previous.liveSidebar && next.sources.liveRpc.state !== 'ready') {
    merged.liveSidebar = previous.liveSidebar;
    liveUsedPrevious = true;
  } else if (next.liveSidebar && previous.liveSidebar) {
    const current = next.liveSidebar;
    const old = previous.liveSidebar;
    const usage = capabilityIsPartial(next.sources.liveRpc, 'rpc.sidebar-snapshot') ? preserveNullValues(current.usage, old.usage) : current.usage;
    const composition = capabilityIsPartial(next.sources.liveRpc, 'rpc.sidebar-composition') ? preserveNullValues(current.composition, old.composition) : current.composition;
    const counts = capabilityIsPartial(next.sources.liveRpc, 'rpc.sidebar-counts') ? preserveNullValues(current.counts, old.counts) : current.counts;
    const activity = capabilityIsPartial(next.sources.liveRpc, 'rpc.activity-status') ? preserveNullValues(current.activity, old.activity) : current.activity;
    const transform = capabilityIsPartial(next.sources.liveRpc, 'rpc.transform-status')
      ? { ...preserveNullValues(current.transform, old.transform), recomp: current.transform.recomp ?? old.transform.recomp }
      : current.transform;
    const cache = capabilityIsPartial(next.sources.liveRpc, 'rpc.cache-status') ? preserveNullValues(current.cache, old.cache) : current.cache;
    liveUsedPrevious = hasPreservedValue(current.usage, old.usage)
      || hasPreservedValue(current.composition, old.composition)
      || hasPreservedValue(current.counts, old.counts)
      || hasPreservedValue(current.activity, old.activity)
      || hasPreservedValue({ hasLastError: current.transform.hasLastError, inProgress: current.transform.inProgress }, {
        hasLastError: old.transform.hasLastError,
        inProgress: old.transform.inProgress,
      })
      || hasPreservedValue(current.cache, old.cache)
      || (current.transform.recomp === null && old.transform.recomp !== null && capabilityIsPartial(next.sources.liveRpc, 'rpc.transform-status'));
    merged.liveSidebar = { usage, composition, counts, activity, transform, cache } as LiveSidebar;
  }
  if (!next.savedSidebar && !merged.liveSidebar && ['error', 'missing', 'unsupported'].includes(next.sources.magicContextDatabase.state)) {
    merged.savedSidebar = previous.savedSidebar;
  }
  if (liveUsedPrevious) merged.sources.liveRpc = staleStatus(next.sources.liveRpc, previous.sources.liveRpc);

  const mcState = next.sources.magicContextDatabase.state;
  const mcFailed = ['error', 'missing', 'unsupported'].includes(mcState);
  const currentMc = next.database.magicContext;
  const previousMc = previous.database.magicContext;
  const counts = mcFailed
    ? previousMc.counts ?? currentMc.counts
    : capabilityIsPartial(next.sources.magicContextDatabase, 'db.session-counts') && currentMc.counts && previousMc.counts
      ? preserveNullValues(currentMc.counts, previousMc.counts)
      : currentMc.counts;
  const context = mcFailed
    ? previousMc.context ?? currentMc.context
    : capabilityIsPartial(next.sources.magicContextDatabase, 'db.session-usage')
      ? currentMc.context ? previousMc.context ? preserveNullValues(currentMc.context, previousMc.context) : currentMc.context : previousMc.context
      : currentMc.context;
  const mcUsedPrevious = (mcFailed && (previousMc.counts !== null || previousMc.context !== null))
    || (currentMc.counts !== null && previousMc.counts !== null && hasPreservedValue(currentMc.counts, previousMc.counts))
    || (currentMc.context !== null && previousMc.context !== null && hasPreservedValue(currentMc.context, previousMc.context))
    || (currentMc.context === null && previousMc.context !== null && !mcFailed);
  if (counts !== currentMc.counts || context !== currentMc.context) {
    merged.database = { ...merged.database, magicContext: { counts, context } };
  }
  if (mcUsedPrevious) merged.sources.magicContextDatabase = staleStatus(next.sources.magicContextDatabase, previous.sources.magicContextDatabase);

  const openCodeState = next.sources.openCodeDatabase.state;
  const openCodeFailed = ['error', 'missing', 'unsupported'].includes(openCodeState);
  const currentOpenCode = next.database.openCode;
  const previousOpenCode = previous.database.openCode;
  const preserveOpenCode = openCodeFailed || (openCodeState === 'partial'
    && currentOpenCode.cacheEvents.length === 0
    && (previousOpenCode.cacheEvents.length > 0 || previousOpenCode.lastInputTokens !== null));
  if (preserveOpenCode) {
    merged.database = { ...merged.database, openCode: previousOpenCode };
    merged.sources.openCodeDatabase = staleStatus(next.sources.openCodeDatabase, previous.sources.openCodeDatabase);
  } else if (openCodeState === 'partial' && previousOpenCode.lastInputTokens !== null && currentOpenCode.lastInputTokens === null) {
    merged.database = { ...merged.database, openCode: { ...currentOpenCode, lastInputTokens: previousOpenCode.lastInputTokens } };
    merged.sources.openCodeDatabase = staleStatus(next.sources.openCodeDatabase, previous.sources.openCodeDatabase);
  }
  return merged;
};
