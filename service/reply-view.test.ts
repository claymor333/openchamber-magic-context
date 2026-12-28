import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Locale } from '../command-view.js';
import { contextCard } from '../context-card.js';
import { currentValues, olderText, loadReplies, newestReply, replyLines, replyList, replyText } from '../reply-view.js';
import { parseDiagnosticsResponse, type CommandReplies, type CommandReply } from '../shared.js';
import { liveSnapshot } from './card-fixtures.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

const LOCALES = ['de', 'es', 'fr', 'ja', 'ko', 'pl', 'pt-BR', 'tr', 'uk', 'zh-CN', 'zh-TW'] as const satisfies readonly Locale[];

const reply = (value: Partial<CommandReply> = {}): CommandReply =>
  ({ id: '1', command: 'flush', kind: 'result', failed: false, text: 'Flushed.', truncated: false, seenAt: '2026-01-02T10:00:00.000Z', ...value });
const replies = (value: Partial<CommandReplies> = {}): CommandReplies =>
  ({ schemaVersion: 1, sessionId: 'ses_one', channel: 'ready', replies: [reply()], ...value });
const answer = (body: unknown, status = 200) => async () => ({ status, body: JSON.stringify(body) });
const draw = (elements: HTMLElement[]): string => {
  const box = new FakeElement('div');
  box.append(...elements as unknown as FakeElement[]);
  return box.text;
};

describe('reply view', () => {
  test('keeps the shown reply after a failed read and after the channel is lost, only in its session', async () => {
    const shown = await loadReplies(null, 'ses_one', answer(replies()));
    assert.deepEqual(shown, replies());
    assert.deepEqual(await loadReplies(shown, 'ses_one', answer({}, 500)), shown);
    assert.deepEqual(await loadReplies(shown, 'ses_one', async () => { throw new Error('offline'); }), shown);
    assert.deepEqual(await loadReplies(shown, 'ses_one', answer(replies({ channel: 'none', replies: [] }))), replies({ channel: 'none' }));
    // A first read that fails has something to say: the view must not wait forever.
    const failed = { schemaVersion: 1, sessionId: 'ses_two', channel: 'error', replies: [] };
    assert.deepEqual(await loadReplies(shown, 'ses_two', answer({}, 500)), failed);
    assert.deepEqual(await loadReplies(null, 'ses_two', async () => { throw new Error('offline'); }), failed);
    // An answer that names another session is not taken.
    assert.deepEqual(await loadReplies(null, 'ses_two', answer(replies())), failed);
    assert.equal(await loadReplies(shown, null, answer(replies())), null);
  });

  test('shows headings without # and never reads a reply as HTML', () => {
    assert.deepEqual(replyLines('## Magic Recomp — Complete\n\nRebuilt #3 sections.\n### More'), [
      { text: 'Magic Recomp — Complete', heading: true }, { text: '', heading: false },
      { text: 'Rebuilt #3 sections.', heading: false }, { text: 'More', heading: true },
    ]);
    installFakeDocument();
    const text = '<img src=x onerror=alert(1)>';
    assert.ok(draw(replyList(replies({ replies: [reply({ text })] }), null, 'en').elements).includes(text));
  });

  test('does not repeat the command name that a reply opens with', () => {
    installFakeDocument();
    const dream = reply({ command: 'dream', text: '## /ctx-dream\n\nRan: verify.' });
    for (const shown of [draw([newestReply(dream, 'en').element]), draw(replyList(replies({ replies: [dream] }), null, 'en').elements)]) {
      assert.equal(shown.split('/ctx-dream').length - 1, 1, shown);
      assert.ok(shown.includes('Ran: verify.'));
    }
    // Another heading says something of its own.
    const rebuild = reply({ command: 'recomp', text: '## Magic Recomp — Complete\n\nRebuilt.' });
    assert.ok(draw([newestReply(rebuild, 'en').element]).includes('Magic Recomp — Complete'));
  });

  test('gives the current values for /ctx-status, and says when the rebuild did not start', () => {
    installFakeDocument();
    const card = contextCard(parseDiagnosticsResponse(JSON.stringify(liveSnapshot()))!, false);
    const values = currentValues(card, 'en');
    assert.deepEqual(values, ['Context: 17.2% · 34K', 'Compacts at 65%', 'History: 38 sections · 0 queued', '12 memories · 4 notes']);
    const status = reply({ command: 'status', kind: 'status', text: '' });
    const panel = draw(replyList(replies({ replies: [status] }), card, 'en').elements);
    for (const line of values) assert.ok(panel.includes(line), line);
    assert.ok(draw([newestReply(status, 'en').element]).includes(replyText('en').cardShows));
    const confirm = reply({ command: 'recomp', kind: 'confirm', text: '' });
    assert.ok(draw([newestReply(confirm, 'en').element]).includes(replyText('en').confirm));
    assert.ok(draw(replyList(replies({ replies: [confirm] }), null, 'en').elements).includes(replyText('en').confirm));
    // The user can confirm in the terminal app, or close it and send the command again.
    for (const locale of ['en', ...LOCALES] as const) {
      assert.match(replyText(locale).confirm, /\/ctx-recomp/, locale);
    }
    assert.match(replyText('en').confirm, /Confirm it in the terminal app, or close that app and send \/ctx-recomp again\./);
  });

  test('counts the older replies in the words and the plural forms of each language', () => {
    for (const locale of ['en', ...LOCALES] as const) {
      for (const count of [1, 2, 5, 21]) {
        assert.match(olderText(locale, count), new RegExp(`(^|\\D)${count}(\\D|$)`), `${locale} ${count}`);
        assert.ok(!olderText(locale, count).includes('{'), locale);
      }
      if (locale !== 'en') assert.notEqual(olderText(locale, 2), olderText('en', 2), locale);
    }
    assert.deepEqual([1, 4].map((count) => olderText('en', count)), ['1 older reply', '4 older replies']);
    assert.deepEqual([1, 2, 5].map((count) => olderText('pl', count)), ['1 starsza odpowiedź', '2 starsze odpowiedzi', '5 starszych odpowiedzi']);
    assert.deepEqual([1, 2, 5, 21].map((count) => olderText('uk', count)), ['1 попередня відповідь', '2 попередні відповіді', '5 попередніх відповідей', '21 попередня відповідь']);
  });

  test('marks a reply that goes on beyond what Work Status shows', () => {
    installFakeDocument();
    assert.equal(newestReply(reply(), 'en').more.hidden, true);
    assert.equal(newestReply(reply({ text: 'a\nb\nc\nd\ne' }), 'en').more.hidden, false);
    assert.equal(newestReply(reply({ truncated: true }), 'en').more.hidden, false);
    assert.equal(newestReply(reply({ text: 'a\n\nb\n\nc\n\nd' }), 'en').more.hidden, true);
  });

  test('says why there is no reply text', () => {
    installFakeDocument();
    const empty = (channel: CommandReplies['channel']) => draw(replyList(replies({ channel, replies: [] }), null, 'en').elements);
    assert.equal(empty('none'), replyText('en').noChannel);
    assert.equal(empty('error'), replyText('en').readFailed);
    assert.equal(empty('ready'), replyText('en').empty);
    // A reply that was shown stays, under the explanation.
    const lost = draw(replyList(replies({ channel: 'none' }), null, 'en').elements);
    assert.ok(lost.includes(replyText('en').noChannel) && lost.includes('Flushed.'));
  });

  test('has every text in every locale', () => {
    for (const locale of LOCALES) {
      for (const [key, value] of Object.entries(replyText(locale))) {
        assert.ok(value && value !== replyText('en')[key as keyof ReturnType<typeof replyText>], `${locale} ${key}`);
      }
      assert.match(replyText(locale).seen, /\{time\}/, locale);
    }
  });
});
