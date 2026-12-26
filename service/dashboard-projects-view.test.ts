import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { projectsView } from '../dashboard/controller-projects.js';
import type { Page } from '../dashboard/view.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

beforeEach(() => installFakeDocument());

type Reply = { status: number; body: string };
const card = { identity: 'git:abc', name: 'alpha', path: '/work/alpha', harnesses: ['opencode2'], sessions: 1, memories: 2, workspace: null, lastActivity: null };
const ready = { status: 200, body: JSON.stringify({ schemaVersion: 1, observedAt: '', state: 'ready', cards: [card], truncated: false }) };

/** The view with reads that stay open until the test answers them. */
const open = () => {
  const answers: Array<(reply: Reply) => void> = [];
  const page: Page = {
    get: () => new Promise<Reply>((resolve) => answers.push(resolve)),
    locale: () => 'en',
    render: () => view.render(),
    load: async () => undefined,
    editing: { allowed: () => false } as Page['editing'],
  };
  const view = projectsView(page);
  const read = () => view.resources()[0]!.reload();
  return { text: () => (view.element as unknown as FakeElement).text, read, answer: (reply: Reply) => answers.shift()!(reply) };
};

describe('dashboard Projects view', () => {
  test('says that it loads the projects only on the first read', async () => {
    const view = open();
    const first = view.read();
    assert.match(view.text(), /Loading projects…/);
    view.answer(ready);
    await first;
    assert.match(view.text(), /alpha/);
    assert.doesNotMatch(view.text(), /Loading projects…/);
    const second = view.read();
    assert.match(view.text(), /alpha/, 'the cards stay on screen during a refresh');
    assert.doesNotMatch(view.text(), /Loading projects…/);
    view.answer(ready);
    await second;
  });

  test('does not go on saying that it loads after the first read fails', async () => {
    const view = open();
    const first = view.read();
    view.answer({ status: 500, body: '' });
    await first;
    assert.doesNotMatch(view.text(), /Loading projects…/);
  });
});
