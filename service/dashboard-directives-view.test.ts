import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { renderDirectives } from '../dashboard/view-directives.js';
import { relativeTime } from '../dashboard/dom.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

beforeEach(() => installFakeDocument());

const memory = (id: number, status: string, content: string) =>
  ({ id, content, status, promotedAt: null, sourceCandidateIds: [] as number[], createdAt: null, updatedAt: null });
const data = {
  active: 1, dismissed: 1, candidateTotal: 1, truncated: false,
  memories: [{ ...memory(1, 'active', 'first'), sourceCandidateIds: [11, 12] }, memory(3, 'dismissed', 'second')],
  candidates: [{ id: 21, content: 'third', sessionId: 'ses_demo0123456789', compartmentStart: 4, compartmentEnd: 6, createdAt: null }],
};

const render = (value: typeof data, filter: 'all' | 'active' | 'dismissed' = 'all', chosen: string[] = []) => {
  const container = new FakeElement('div');
  renderDirectives(container as unknown as HTMLElement, value, filter, 'en', (next) => chosen.push(next));
  return container;
};
const withClass = (container: FakeElement, name: string) => container.findAll((element) => element.className.split(' ').includes(name));
const texts = (container: FakeElement, name: string) => withClass(container, name).map((element) => element.text);

describe('dashboard user directives page', () => {
  test('has the heading, the counts and the two sections of the dashboard', () => {
    const page = render(data);
    assert.deepEqual(texts(page, 'section-title'), ['User Memories']);
    assert.match(page.text, /1 active · 1 dismissed/);
    assert.deepEqual(texts(page, 'category-header'), ['Stable User Memories (2)', 'Candidates (1)']);
  });

  test('filters by status with the picker of the dashboard', () => {
    const chosen: string[] = [];
    const page = render(data, 'all', chosen);
    assert.deepEqual(texts(page, 'fsel-value'), ['All status']);
    const options = withClass(page, 'fsel-option');
    assert.deepEqual(options.map((option) => option.text), ['All status', 'Active', 'Dismissed']);
    options[2]!.emit('click');
    assert.deepEqual(chosen, ['dismissed']);
    assert.deepEqual(texts(render(data, 'dismissed'), 'category-header'), ['Stable User Memories (1)', 'Candidates (1)']);
  });

  test('shows each entry as the dashboard card, with its number first', () => {
    const page = render(data);
    assert.deepEqual(texts(page, 'card-title'), ['#1 first', '#3 second', '#21 third']);
    assert.deepEqual(texts(page, 'pill'), ['active', 'dismissed', 'candidate']);
    assert.match(page.text, /from candidates: 11, 12/);
    const session = page.find((element) => element.textContent === 'session: ses_demo…')!;
    assert.equal(session.getAttribute('title'), 'ses_demo0123456789');
    assert.match(page.text, /compartments: 4–6/);
  });

  test('uses the empty texts of the dashboard', () => {
    const page = render({ ...data, memories: [], candidates: [] });
    assert.match(page.text, /No user memories found/);
    assert.match(page.text, /No pending candidates/);
  });
});

describe('dashboard ages', () => {
  test('count whole units, as dashboard v0.21.7 does', () => {
    const now = Date.parse('2026-12-25T12:00:00Z');
    const age = (hours: number) => relativeTime(new Date(now - hours * 3_600_000).toISOString(), 'en', now);
    assert.equal(age(60), '2 days ago');
    assert.equal(age(90), '3 days ago');
    assert.equal(age(1.75), '1 hr. ago');
    assert.equal(age(-60), 'in 2 days');
  });
});
