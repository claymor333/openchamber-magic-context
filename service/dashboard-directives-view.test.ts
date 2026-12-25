import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { renderDirectives } from '../dashboard/view-directives.js';
import { age } from '../dashboard/age.js';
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
    const after = (hours: number) => age(new Date(now - hours * 3_600_000).toISOString(), 'en', now);
    assert.equal(after(60), '2d ago');
    assert.equal(after(90), '3d ago');
    assert.equal(after(1.75), '1h ago');
    assert.equal(after(-60), 'in 2d');
  });

  test('are written on User Directives in the short form of the other pages', () => {
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
    const page = render({
      ...data,
      memories: [{ ...memory(1, 'active', 'first'), promotedAt: ago(60), createdAt: ago(90) }],
      candidates: [{ ...data.candidates[0]!, createdAt: ago(2) }],
    } as unknown as typeof data);
    assert.match(page.text, /promoted 2d ago 3d ago/);
    assert.match(page.text, /2h ago/);
  });
});
