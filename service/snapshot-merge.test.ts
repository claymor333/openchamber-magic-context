// A source is marked stale only when a value that the reader returns is an old one.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mergeSnapshot } from '../snapshot-merge.js';
import type { DiagnosticsResponse, ProviderStatus } from '../shared.js';
import { liveSnapshot } from './card-fixtures.js';

/** The next read, with the live source partial in these capabilities. */
const partial = (unavailable: ProviderStatus['capabilities'][number]['id'][]): DiagnosticsResponse => {
  const next = liveSnapshot();
  next.sources.liveRpc = {
    ...next.sources.liveRpc, state: 'partial', observedAt: '2026-12-28T11:00:10.000Z',
    capabilities: unavailable.map((id) => ({ id, state: 'unavailable' as const })),
  };
  return next;
};

describe('the old values of a snapshot', () => {
  test('are none when only status-detail did not answer', () => {
    // As the service maps it: the fields of status-detail are null, and the sources of the shown values are not partial.
    const next = partial(['rpc.status-detail']);
    Object.assign(next.liveSidebar!.cache, { ttlMs: null, remainingMs: null, expired: null });
    next.liveSidebar!.activity.historianFailures = null;
    const merged = mergeSnapshot(liveSnapshot(), next);
    assert.equal(merged.sources.liveRpc.freshness, 'fresh');
    assert.equal(merged.sources.liveRpc.observedAt, '2026-12-28T11:00:10.000Z');
  });

  test('are marked when a value of a partial capability is kept', () => {
    const next = partial(['rpc.sidebar-composition']);
    next.liveSidebar!.composition.systemPromptTokens = null;
    const merged = mergeSnapshot(liveSnapshot(), next);
    assert.equal(merged.liveSidebar!.composition.systemPromptTokens, 5_000);
    assert.equal(merged.sources.liveRpc.freshness, 'stale');
  });

  test('are none when the database returns no context that it could have kept', () => {
    const context = { inputTokens: 34_400, contextLimit: 200_000, usagePercent: 17.2 };
    const merged = mergeSnapshot(liveSnapshot({ context }), liveSnapshot({ context: null }));
    assert.equal(merged.database.magicContext.context, null);
    assert.equal(merged.sources.magicContextDatabase.freshness, 'fresh');
  });

  test('are none when the OpenCode database fails and there was nothing to keep', () => {
    const next = liveSnapshot();
    next.sources.openCodeDatabase = { ...next.sources.openCodeDatabase, state: 'error', freshness: 'unknown' };
    const previous = liveSnapshot({ events: [] });
    previous.database.openCode.lastInputTokens = null;
    assert.equal(mergeSnapshot(previous, next).sources.openCodeDatabase.freshness, 'unknown');
  });

  test('are marked when the OpenCode database fails and its last values are kept', () => {
    const next = liveSnapshot();
    next.sources.openCodeDatabase = { ...next.sources.openCodeDatabase, state: 'error', freshness: 'unknown' };
    const previous = liveSnapshot();
    previous.database.openCode.lastInputTokens = 34_400;
    assert.equal(mergeSnapshot(previous, next).sources.openCodeDatabase.freshness, 'stale');
  });
});
