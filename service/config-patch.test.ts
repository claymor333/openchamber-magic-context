import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { onlyChanged, patchConfig, type ConfigChange } from './config-patch.js';
import { parseJsonc } from './dashboard-config.js';

describe('config patch: speed', () => {
  test('removes the last setting of a line in linear time after a long run of spaces', () => {
    const spaces = ' '.repeat(100_000);
    const started = performance.now();
    const result = patchConfig(`{ "unlisted":${spaces}1, "language": "de" }\n`, parseJsonc, [{ path: ['language'], remove: true }]);
    const took = performance.now() - started;
    assert.deepEqual(result, { text: `{ "unlisted":${spaces}1 }\n` });
    assert.ok(took < 1000, `took ${Math.round(took)} ms`);
  });
});

// Random files and changes. Each case comes from its number alone, so a failing one can be run again.
const CASES = 20_000;
const TIME_LIMIT_MS = 30_000;
const NAMES = ['a', 'b', 'c', 'dreamer'];

const generator = (seed: number) => (below: number): number => {
  seed = (seed * 48_271) % 2_147_483_647;
  return seed % below;
};

const randomCase = (number: number) => {
  const below = generator(number * 7_919 + 13);
  const pick = <T>(list: readonly T[]) => list[below(list.length)]!;
  const eol = pick(['\n', '\r\n']);
  const lines = below(3) > 0;
  const comments: string[] = [];
  const comment = () => {
    const made = lines && below(2) ? `// c${comments.length};` : `/* c${comments.length}; */`;
    comments.push(made);
    return made.startsWith('//') ? made + eol : `${made} `;
  };
  const gap = () => (lines && below(2) ? eol + pick(['  ', '\t', '']) : pick(['', ' '])) + (below(6) ? '' : comment());
  const object = (depth: number): string => {
    const names = [...NAMES].sort(() => below(3) - 1).slice(0, below(4));
    const body = names.map((name) => `${gap()}"${name}"${gap()}:${gap()}`
      + `${depth < 2 && !below(3) ? object(depth + 1) : pick(['1', 'true', '"x,}//"', '[1, 2]'])}${gap()}`).join(',');
    return `{${body}${names.length && !below(3) ? ',' : ''}${gap()}}`;
  };
  const text = object(0) + eol;
  const config = parseJsonc(text) as Record<string, unknown>;
  const paths = (value: object, prefix: string[] = []): string[][] => Object.entries(value).flatMap(([name, item]) =>
    [[...prefix, name], ...item && typeof item === 'object' && !Array.isArray(item) ? paths(item, [...prefix, name]) : []]);
  const existing = paths(config);
  const changes: ConfigChange[] = [];
  for (let count = 1 + below(4); count > 0; count -= 1) {
    const path = below(3) && existing.length ? pick(existing) : Array.from({ length: 1 + below(3) }, () => pick([...NAMES, 'new']));
    const joined = `${path.join('.')}.`;
    if (changes.some((other) => `${other.path.join('.')}.`.startsWith(joined) || joined.startsWith(`${other.path.join('.')}.`))) continue;
    const value = path.reduce<any>((node, name) => node?.[name], config);
    if (value && typeof value === 'object' && !Array.isArray(value)) continue;
    changes.push(below(2) ? { path, remove: true } : { path, value: pick([2, false, 'y', ['z']]) });
  }
  return { text, config, changes, comments };
};

describe('config patch: random files', () => {
  test(`keeps every comment and changes only what was asked, in ${CASES} cases`, () => {
    const started = performance.now();
    let written = 0;
    for (let number = 1; number <= CASES; number += 1) {
      assert.ok(performance.now() - started < TIME_LIMIT_MS, `case ${number}: over ${TIME_LIMIT_MS} ms`);
      const { text, config, changes, comments } = randomCase(number);
      const at = `case ${number}: ${JSON.stringify(text)} ${JSON.stringify(changes)}`;
      assert.ok(config, at);
      if (!changes.length) continue;
      const result = patchConfig(text, parseJsonc, changes, ['dreamer']);
      // A change that does not fit the file, such as a setting below a number.
      if ('code' in result) continue;
      written += 1;
      const after = parseJsonc(result.text) as Record<string, unknown> | null;
      assert.ok(after && onlyChanged(config, after, changes), at);
      assert.deepEqual(comments.filter((comment) => !result.text.includes(comment)), [], at);
      // Kept when it was there: only a change of `dreamer` itself takes it away.
      if (Object.hasOwn(config, 'dreamer') && !changes.some((change) => change.path.length === 1 && change.path[0] === 'dreamer')) {
        assert.ok(Object.hasOwn(after, 'dreamer'), at);
      }
    }
    assert.ok(written > CASES / 2, `only ${written} cases changed a file`);
  });
});
