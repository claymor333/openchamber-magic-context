import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import fs from 'node:fs/promises';
import { supportedLocales } from '../command-view.js';
import { copy } from '../dashboard/copy.js';
import { createResource } from '../dashboard/resource.js';
import { renderDirectives } from '../dashboard/view-directives.js';
import { renderProjects } from '../dashboard/view-projects.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

beforeEach(() => installFakeDocument());

const ready = (value: number) => ({ status: 200, body: JSON.stringify({ state: 'ready', value }) });
const parse = (body: string) => JSON.parse(body) as { state: 'ready' | 'missing'; value: number };

describe('dashboard page data', () => {
  test('keeps the last good data and marks it old when a read fails', async () => {
    const replies = [ready(1), { status: 500, body: '' }, { status: 200, body: JSON.stringify({ state: 'missing' }) }, ready(2)];
    const resource = createResource(async () => replies.shift()!, parse);
    await resource.reload();
    assert.deepEqual([resource.data?.value, resource.failure], [1, null]);
    const readAt = resource.readAt;
    await resource.reload();
    assert.deepEqual([resource.data?.value, resource.failure, resource.readAt], [1, 'error', readAt]);
    await resource.reload();
    assert.deepEqual([resource.data?.value, resource.failure], [1, 'missing']);
    await resource.reload();
    assert.deepEqual([resource.data?.value, resource.failure], [2, null]);
  });

  test('shows a first failed read as unavailable, with no data', async () => {
    const resource = createResource(async () => { throw new Error('offline'); }, parse);
    await resource.reload();
    assert.deepEqual([resource.data, resource.failure], [null, 'error']);
  });

  test('drops an answer that was asked before the data was reset', async () => {
    let release: (value: { status: number; body: string }) => void = () => undefined;
    const replies = [new Promise<{ status: number; body: string }>((resolve) => { release = resolve; }), Promise.resolve(ready(2))];
    const resource = createResource(() => replies.shift()!, parse);
    const first = resource.reload();
    resource.reset();
    await resource.reload();
    release(ready(1));
    await first;
    assert.equal(resource.data?.value, 2);
  });
});

describe('dashboard page text', () => {
  test('has every string in all 12 locales, with the same placeholders', () => {
    assert.equal(supportedLocales.length, 12);
    const placeholders = (text: string) => (text.match(/\{[a-z]+\}/gi) ?? []).sort().join();
    for (const locale of supportedLocales) {
      assert.deepEqual(Object.keys(copy[locale]).sort(), Object.keys(copy.en).sort(), locale);
      for (const [key, value] of Object.entries(copy[locale])) {
        assert.ok(value.length > 0, `${locale}.${key}`);
        assert.equal(placeholders(value), placeholders(copy.en[key as keyof typeof copy.en]), `${locale}.${key}`);
      }
    }
  });

  test('inserts directive markup as text', () => {
    const markup = '<img src=x onerror=alert(1)> **not bold**';
    const container = new FakeElement('div');
    renderDirectives(container as unknown as HTMLElement, {
      active: 1, dismissed: 0, candidateTotal: 1, truncated: false,
      memories: [{ id: 1, content: markup, status: 'active', promotedAt: null, sourceCandidateIds: [], createdAt: null, updatedAt: null }],
      candidates: [{ id: 2, content: `candidate ${markup}`, sessionId: 'ses_x', compartmentStart: 1, compartmentEnd: 2, createdAt: null }],
    }, 'all', 'en');
    assert.ok(container.find((element) => element.textContent === markup));
    assert.ok(container.find((element) => element.textContent === `candidate ${markup}`));
    assert.equal(container.find((element) => element.tagName === 'img'), undefined);
  });

  test('never uses an HTML sink', async () => {
    const directory = new URL('../dashboard/', import.meta.url);
    for (const name of await fs.readdir(directory)) {
      if (!name.endsWith('.ts')) continue;
      const source = await fs.readFile(new URL(name, directory), 'utf8');
      assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/, name);
    }
  });
});

describe('dashboard projects view', () => {
  const card = (name: string, extra: Record<string, unknown> = {}) => ({
    identity: `git:${name}`, name, path: `/work/${name}`, harnesses: ['opencode2'], sessions: 1, memories: 2, workspace: null, lastActivity: null, ...extra,
  });
  const data = { truncated: false, cards: [card('Alpha', { workspace: 'Team <b>' }), card('beta', { memories: null, sessions: 3 })] };
  const shown = (query: string) => {
    const container = new FakeElement('div');
    renderProjects(container as unknown as HTMLElement, data, query, 'en');
    return container;
  };

  test('searches name, path, identity and workspace without regard to case', () => {
    const names = (query: string) => shown(query).findAll((element) => element.tagName === 'h3').map((element) => element.textContent);
    assert.deepEqual(names(''), ['Alpha', 'beta']);
    assert.deepEqual(names('ALPHA'), ['Alpha']);
    assert.deepEqual(names('/work/be'), ['beta']);
    assert.deepEqual(names('git:beta'), ['beta']);
    assert.deepEqual(names('team'), ['Alpha']);
    assert.match(shown('nothing').text, /No project matches/);
  });

  test('shows an unknown memory count as unknown, not as zero, and keeps markup as text', () => {
    const view = shown('');
    assert.match(view.text, /Memories: —/);
    assert.match(view.text, /Sessions: 3/);
    assert.ok(view.find((element) => element.textContent === 'Team <b>'));
    assert.match(view.text, /2 of 2 projects/);
  });
});

describe('dashboard page manifest', () => {
  test('declares a phone page without a new permission or a higher minimum version', async () => {
    const manifest = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8')).openchamber;
    assert.deepEqual(manifest.contributes.page, { entry: 'dashboard/index.html', title: 'Magic Context', mobile: true });
    assert.deepEqual(manifest.contributes.capabilities, ['notify']);
    assert.equal(manifest.engines.openchamber, '>=2.10.2');
    await fs.access(new URL('../dashboard/index.html', import.meta.url));
  });
});
