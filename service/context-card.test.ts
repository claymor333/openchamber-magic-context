// What the Work Status card may show from one snapshot.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { contextCard, type CardModel } from '../context-card.js';
import { liveSnapshot, savedSnapshot } from './card-fixtures.js';

const tokens = (card: CardModel) => Object.fromEntries(card.parts.map((part) => [part.id, part.tokens]));

describe('Work Status card from a live snapshot', () => {
  test('groups the tokens into the five parts and names what is left over', () => {
    const card = contextCard(liveSnapshot(), false)!;
    assert.equal(card.source, 'live');
    assert.deepEqual(tokens(card), { system: 5_000, history: 8_400, memories: 700, conversation: 14_000, tools: 6_000, other: 300 });
    assert.deepEqual([card.percent, card.tokens, card.compactsAt], [17.2, 34_400, 65]);
    // The bar fills as far as the percentage, split as the tokens are.
    assert.ok(Math.abs(card.parts.reduce((sum, part) => sum + part.share!, 0) - 17.2) < 1e-9);
    assert.ok(Math.abs(card.parts[0]!.share! - 17.2 * 5_000 / 34_400) < 1e-9);
  });

  test('takes the cache rate from the last reply', () => {
    assert.equal(contextCard(liveSnapshot(), false)!.cacheRate, 0.979);
    assert.equal(contextCard(liveSnapshot({ events: [] }), false)!.cacheRate, null);
  });

  test('has the counts and the activity', () => {
    const card = contextCard(liveSnapshot(), false)!;
    assert.deepEqual([card.sections, card.queued, card.memories, card.notes], [38, 0, 12, 4]);
    assert.deepEqual([card.historian, card.dreamerRunning, card.dreamerRanAt], ['idle', false, 1_800_000_000_000]);
    assert.equal(card.stale, false);
  });

  test('puts a part that is not known into the remainder, never to zero', () => {
    const card = contextCard(liveSnapshot({ composition: { memoryTokens: null, factTokens: null } }), false)!;
    assert.equal(tokens(card).memories, null);
    assert.equal(tokens(card).history, null);
    assert.equal(tokens(card).other, 34_400 - 5_000 - 14_000 - 6_000);
  });

  test('draws no parts when they are more than the total', () => {
    const card = contextCard(liveSnapshot({ usage: { inputTokens: 10_000, usagePercent: 5 } }), false)!;
    assert.ok(card.parts.every((part) => part.share === null));
    assert.equal(tokens(card).other, undefined);
    assert.equal(card.percent, 5);
  });

  test('knows that there is no response yet', () => {
    const card = contextCard(liveSnapshot({ usage: { inputTokens: 0, usagePercent: 0 }, composition: {
      systemPromptTokens: 0, compartmentTokens: 0, factTokens: 0, memoryTokens: 0, docsTokens: 0, profileTokens: 0, conversationTokens: 0, toolCallTokens: 0, toolDefinitionTokens: 0,
    }, events: [] }), false)!;
    assert.equal(card.noResponse, true);
    assert.deepEqual([card.percent, card.tokens, card.cacheRate], [null, null, null]);
    assert.ok(card.parts.every((part) => part.tokens === null && part.share === null));
  });

  test('has no compacting point when compaction is off', () => {
    const card = contextCard(liveSnapshot({ cache: { compactionEnabled: false } }), false)!;
    assert.equal(card.compactsAt, null);
    assert.equal(card.compactionOff, true);
  });
});

describe('Work Status card from saved values', () => {
  test('shows only what was saved, and marks the rest unavailable', () => {
    const card = contextCard(savedSnapshot(), false)!;
    assert.equal(card.source, 'saved');
    assert.equal(card.savedAt, '2026-12-28T10:00:00.000Z');
    assert.deepEqual(tokens(card), { system: 5_000, history: null, memories: null, conversation: 22_000, tools: 3_000, other: 4_400 });
    assert.deepEqual([card.percent, card.tokens, card.compactsAt, card.compactionOff], [17.2, 34_400, null, false]);
    assert.deepEqual([card.sections, card.queued, card.memories, card.notes], [38, 0, 12, 4]);
    assert.deepEqual([card.historian, card.dreamerRunning, card.dreamerRanAt], ['idle', false, Date.parse('2026-12-28T08:00:00.000Z')]);
  });

  test('never takes the uncached input of the last reply for the context size', () => {
    const card = contextCard(savedSnapshot({ context: null }), false)!;
    assert.deepEqual([card.percent, card.tokens], [null, null]);
    assert.equal(tokens(card).system, 5_000);
    assert.equal(tokens(card).other, undefined);
  });
});

describe('Work Status card after a failed read', () => {
  test('keeps the values and marks them old', () => {
    assert.equal(contextCard(liveSnapshot(), true)!.stale, true);
    const old = liveSnapshot();
    old.sources.liveRpc.freshness = 'stale';
    assert.equal(contextCard(old, false)!.stale, true);
  });

  test('ignores an old Magic Context database while the live values give all that the card shows', () => {
    const stale = (snapshot: ReturnType<typeof liveSnapshot>) => {
      snapshot.sources.magicContextDatabase.freshness = 'stale';
      return snapshot;
    };
    assert.equal(contextCard(stale(liveSnapshot()), false)!.stale, false);
    // A count that the live values do not give comes from the database.
    for (const count of ['compartments', 'memories', 'pendingOperations', 'sessionNotes'] as const) {
      const snapshot = stale(liveSnapshot());
      snapshot.liveSidebar!.counts[count] = null;
      assert.equal(contextCard(snapshot, false)!.stale, true, count);
    }
    assert.equal(contextCard(stale(savedSnapshot()), false)!.stale, true);
  });

  test('has no card without a snapshot, or without anything from Magic Context', () => {
    assert.equal(contextCard(null, true), null);
    assert.equal(contextCard(savedSnapshot({ saved: null, context: null, counts: null }), false), null);
  });
});
