import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import fs from 'node:fs/promises';
import { parseManifestJson } from '@openchamber/sdk/schemas';
import { commandLines, commandNotice, commandSummary, loadCommandState, type CommandState } from '../command-view.js';
import type { CommandOutcomes } from '../shared.js';

const outcomes: CommandOutcomes = {
  schemaVersion: 1,
  sessionId: 'ses_one',
  database: 'ready',
  recomp: { latest: { status: 'success', sections: 5, fromMessage: 1, toMessage: 95, at: '2026-12-25T06:00:00.000Z' } },
  history: { latest: { status: 'noop', sections: 0, at: '2026-12-25T07:00:00.000Z' } },
  dream: { latest: { at: '2026-12-25T05:00:00.000Z', tasks: ['verify'], succeeded: 0, failed: 1 } },
  queuedDrops: 2,
  embedding: { embedded: 13, sections: 14 },
  requests: null,
};

const state = (value: Partial<CommandState> = {}): CommandState => ({ sessionId: 'ses_one', outcomes, failed: false, ...value });

const values = (current: CommandState): string[] => commandLines(current, 'en').map((line) => `${line.label}: ${line.value}`);

describe('command result view', () => {
  test('describes each stored result and marks failures', () => {
    const lines = values(state());
    assert.equal(lines.length, 5);
    assert.match(lines[0]!, /^Rebuild: Done · sections: 5 · messages 1–95 · /);
    assert.match(lines[1]!, /^History update: Nothing new · /);
    assert.match(lines[2]!, /^Dreamer: verify · done: 0, failed: 1 · /);
    assert.equal(lines[3], 'Queued drops: 2');
    assert.equal(lines[4], 'Embedded sections: 13 / 14');
    assert.equal(commandLines(state(), 'en')[2]!.tone, 'error');
  });

  test('adds a line only for a command request that the log still shows', () => {
    const lines = values(state({ outcomes: { ...outcomes, requests: { recomp: '2026-12-25T08:00:00.000Z', wrapup: null, embed: null } } }));
    assert.equal(lines.length, 6);
    assert.match(lines[5]!, /^Rebuild requested: /);
  });

  test('keeps "unavailable" and "no run yet" apart and never shows zero for either', () => {
    const lines = values(state({ outcomes: { ...outcomes, recomp: null, history: { latest: null }, dream: null, queuedDrops: null, embedding: null } }));
    assert.deepEqual(lines, [
      'Rebuild: Unavailable', 'History update: No run yet', 'Dreamer: Unavailable',
      'Queued drops: Unavailable', 'Embedded sections: Unavailable',
    ]);
  });

  test('explains a missing session, a missing database, and a failed refresh', () => {
    assert.equal(commandNotice(state({ sessionId: null, outcomes: null }), 'en'), 'Open a session to see its Magic Context details.');
    const noDatabase = state({ outcomes: { ...outcomes, database: 'missing' } });
    assert.equal(commandNotice(noDatabase, 'en'), 'The Magic Context database is not available.');
    assert.deepEqual(commandLines(noDatabase, 'en'), []);
    assert.equal(commandNotice(state({ failed: true }), 'en'), 'Update failed. These are the last known values.');
    // A first read that fails has no values to show.
    assert.equal(commandNotice(state({ outcomes: null, failed: true }), 'en'), 'The command results could not be read.');
    assert.equal(commandNotice(state(), 'en'), null);
  });

  test('has its own words for no session and for a failed first read in every locale', () => {
    const none = state({ sessionId: null, outcomes: null });
    const first = state({ outcomes: null, failed: true });
    for (const locale of ['de', 'es', 'fr', 'ja', 'ko', 'pl', 'pt-BR', 'tr', 'uk', 'zh-CN', 'zh-TW'] as const) {
      assert.match(commandNotice(none, locale)!, /Magic[ -]Context/, locale);
      assert.notEqual(commandNotice(first, locale), commandNotice(state({ failed: true }), locale), locale);
      assert.notEqual(commandNotice(first, locale), commandNotice(first, 'en'), locale);
    }
  });

  test('summarizes the newest run in at most 60 characters', () => {
    assert.match(commandSummary(state(), 'en')!, /^History update: Nothing new · /);
    for (const locale of ['de', 'es', 'fr', 'ja', 'ko', 'pl', 'pt-BR', 'tr', 'uk', 'zh-CN', 'zh-TW'] as const) {
      assert.ok(commandSummary(state(), locale)!.length <= 60, locale);
      assert.equal(commandLines(state(), locale).length, 5);
    }
    assert.equal(commandSummary(state({ outcomes: null }), 'en'), null);
  });

  test('shows a Dreamer run without a succeeded or failed task as skipped, not done', () => {
    const skipped = state({
      outcomes: {
        ...outcomes, recomp: { latest: null }, history: { latest: null },
        dream: { latest: { at: '2026-12-25T05:00:00.000Z', tasks: ['curate'], succeeded: 0, failed: 0 } },
      },
    });
    assert.match(values(skipped)[2]!, /^Dreamer: curate · Skipped · /);
    assert.match(commandSummary(skipped, 'en')!, /^Dreamer: Skipped · /);
    const words = {
      de: 'Übersprungen', es: 'Omitido', fr: 'Ignoré', ja: 'スキップ', ko: '건너뜀', pl: 'Pominięto',
      'pt-BR': 'Ignorado', tr: 'Atlandı', uk: 'Пропущено', 'zh-CN': '已跳过', 'zh-TW': '已略過',
    } as const;
    for (const [locale, word] of Object.entries(words) as [keyof typeof words, string][]) {
      assert.ok(commandLines(skipped, locale)[2]!.value.includes(`curate · ${word} · `), locale);
      assert.ok(commandSummary(skipped, locale)!.includes(`: ${word} · `), locale);
    }
  });

  test('keeps the last good result of the same session when a read fails', async () => {
    const good = await loadCommandState(state({ outcomes: null }), 'ses_one', async () => ({ status: 200, body: JSON.stringify(outcomes) }));
    assert.deepEqual(good, state());
    const failed = await loadCommandState(good, 'ses_one', async () => ({ status: 500, body: '' }));
    assert.deepEqual(failed, state({ failed: true }));
    const other = await loadCommandState(good, 'ses_two', async () => { throw new Error('offline'); });
    assert.deepEqual(other, { sessionId: 'ses_two', outcomes: null, failed: true });
    const wrongSession = await loadCommandState(state({ sessionId: 'ses_two', outcomes: null }), 'ses_two', async () => ({ status: 200, body: JSON.stringify(outcomes) }));
    assert.equal(wrongSession.outcomes, null);
    assert.deepEqual(await loadCommandState(good, null, async () => { throw new Error('unused'); }), { sessionId: null, outcomes: null, failed: false });
  });

  test('ships a Work Status section that the pinned SDK accepts', async () => {
    const source = await fs.readFile(new URL('../package.json', import.meta.url), 'utf8');
    const result = parseManifestJson(source);
    assert.equal(result.ok, true, JSON.stringify(result));
    const section = JSON.parse(source).openchamber.contributes.statusSection;
    assert.equal(section.entry, 'status/index.html');
    await fs.access(new URL(`../${section.entry}`, import.meta.url));
    await fs.access(new URL('../status/main.js', import.meta.url));
  });
});
