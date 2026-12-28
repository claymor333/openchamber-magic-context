// The rows of the card that the built-in card has too.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { cardContents, updateCard } from '../card-view.js';
import { cost, liveSnapshot, repository } from './card-fixtures.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';
import type { CardExtras } from '../card-extras.js';
import { supportedLocales } from '../command-view.js';

const extras = (changes: Partial<CardExtras> = {}): CardExtras => ({ cost: cost(), repository: repository(), old: false, ...changes });

const render = (value: CardExtras | undefined, { locale = 'en', snapshot = liveSnapshot(), sessionId = 'ses_one' as string | null } = {}) => {
  installFakeDocument();
  const opened: string[] = [];
  const box = new FakeElement('div');
  updateCard(box as unknown as HTMLElement, cardContents(sessionId, snapshot, false, locale as 'en', true, value, (surface) => { opened.push(surface); }));
  const lines = box.children;
  const line = (name: string) => box.find((element) => element.className.split(' ').includes(name));
  return { box, lines, line, opened, text: box.text };
};

describe('the card with cost and repository', () => {
  test('has project, branch, changed files, and cost beside the percentage, in the order of the built-in card', () => {
    const { lines, text } = render(extras());
    assert.deepEqual(lines.slice(0, 3).map((element) => element.text), ['invented', 'main ↑46', '3 files changed +12 −4']);
    assert.match(lines[3]!.text, /^Context 17\.2% · 34K · \$246\.5376$/);
    assert.ok(text.includes('Session $99.3606 · Subagents $147.177'), text);
  });

  test('puts the bar under the figures that a cost makes long, as the built-in card does', () => {
    const context = (value: CardExtras) => render(value).line('mc-usage')!.className;
    assert.equal(context(extras()), 'mc-item mc-usage mc-stacked');
    assert.equal(context(extras({ cost: cost({ total: null }) })), 'mc-item mc-usage');
  });

  test('shows how far the branch is behind, and one changed file', () => {
    const { text } = render(extras({ repository: repository({ ahead: 0, behind: 3, changes: { files: 1, additions: 0, deletions: 0 } }) }));
    assert.ok(text.includes('main ↓3'), text);
    assert.ok(!text.includes('↑'), text);
    assert.ok(text.includes('1 file changed'), text);
    assert.ok(!text.includes('+0'), text);
  });

  test('warns of an operation in progress, above the other rows', () => {
    const { lines } = render(extras({ repository: repository({ operation: 'cherry-pick' }) }));
    assert.equal(lines[0]!.text, 'Cherry-pick in progress');
  });

  test('hides what does not exist, and guesses nothing', () => {
    const none = render(extras({
      cost: cost({ total: null, own: null, subagents: null }),
      repository: repository({ project: null, branch: null, ahead: null, behind: null, changes: null }),
    }));
    assert.ok(!none.text.includes('$'), none.text);
    assert.match(none.lines[0]!.text, /^Context 17\.2% · 34K$/);
    const clean = render(extras({ repository: repository({ changes: { files: 0, additions: 0, deletions: 0 } }) }));
    assert.ok(!clean.text.includes('changed'), clean.text);
    const outside = render(extras({ repository: repository({ repository: false, project: null, branch: null, changes: null }) }));
    assert.match(outside.lines[0]!.text, /^Context/);
  });

  test('shows no cost of zero, and no split without a cost of subagents', () => {
    assert.ok(!render(extras({ cost: cost({ total: 0, own: 0, subagents: 0 }) })).text.includes('$'));
    for (const value of [cost({ total: 2, own: 2, subagents: 0 }), cost({ total: 2, own: 2, subagents: 0, subagentCount: 0 })]) {
      const { text } = render(extras({ cost: value }));
      assert.ok(text.includes('$2') && !text.includes('Subagents'), text);
    }
  });

  test('keeps the repository rows when Magic Context has no data', () => {
    const { text } = render(extras(), { snapshot: null as never });
    assert.ok(text.startsWith('invented main ↑46'), text);
    assert.ok(text.includes('Loading'), text);
  });

  test('has nothing without a session', () => {
    assert.equal(render(extras(), { sessionId: null }).lines.length, 0);
  });

  test('says once that values are old', () => {
    const { text } = render(extras({ old: true }));
    assert.equal(text.split('Old values').length, 2, text);
  });

  test('opens the Git panel from the branch, and the changes from the changed files', () => {
    const page = render(extras());
    for (const element of page.box.findAll((candidate) => candidate.tagName === 'button')) element.emit('click');
    assert.deepEqual(page.opened, ['git', 'diff']);
    const branch = page.box.find((element) => element.getAttribute('data-surface') === 'git')!;
    assert.equal(branch.getAttribute('aria-label'), 'main ↑46. Open Git panel');
  });

  test('keeps the focus on a row that changes', () => {
    const page = render(extras());
    const button = () => page.box.find((element) => element.getAttribute('data-surface') === 'git')!;
    button().focus();
    updateCard(page.box as unknown as HTMLElement, cardContents('ses_one', liveSnapshot(), false, 'en', true, extras({ repository: repository({ ahead: 47 }) }), () => {}));
    assert.ok(button().text.includes('↑47'));
    assert.equal((globalThis.document.activeElement as unknown as FakeElement), button());
  });

  test('has its words in every language', () => {
    for (const locale of supportedLocales) {
      const { text } = render(extras({ repository: repository({ operation: 'bisect' }) }), { locale });
      assert.ok(!text.includes('undefined') && !text.includes('{'), `${locale}: ${text}`);
    }
  });
});
