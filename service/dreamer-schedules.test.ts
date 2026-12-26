// What a change of a Dreamer task schedule must write beside itself.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ConfigChange } from './config-writer.js';
import { withVerifyBroad } from './dreamer-schedules.js';

const set = (name: string, value: unknown): ConfigChange => ({ path: name.split('.'), value });
const BROAD = 'dreamer.tasks.verify-broad.schedule';
/** The changes that the writer gets for one change, over this combined `dreamer.tasks`. */
const written = (tasks: unknown, ...changes: ConfigChange[]) => withVerifyBroad(tasks, changes).slice(changes.length);
const on = { schedule: '0 3 * * *' };

describe('dreamer schedules: verify-broad, which Magic Context derives from verify while it has no entry', () => {
  test('stays on when verify goes off', () => {
    assert.deepEqual(written({ verify: on }, set('dreamer.tasks.verify.schedule', '')), [set(BROAD, '0 4 * * 0')]);
  });

  test('stays off when verify goes on', () => {
    assert.deepEqual(written({ verify: { schedule: '' } }, set('dreamer.tasks.verify.schedule', '0 1 * * *')), [set(BROAD, '')]);
    assert.deepEqual(written({ curate: on }, set('dreamer.tasks.verify.schedule', '0 1 * * *')), [set(BROAD, '')]);
  });

  test('stays weekly when verify is the first entry', () => {
    assert.deepEqual(written(undefined, set('dreamer.tasks.verify.schedule', '')), [set(BROAD, '0 4 * * 0')]);
  });

  test('is written with each change of a task, not only of verify', () => {
    assert.deepEqual(written({ verify: on }, set('dreamer.tasks.curate.schedule', '')), [set(BROAD, '0 4 * * 0')]);
    assert.deepEqual(written({}, set('dreamer.tasks.retrospective.recency_days', 9)), [set(BROAD, '')]);
  });

  test('is left alone when it has an entry, when the change sets it, and when no task changes', () => {
    assert.deepEqual(written({ verify: on, 'verify-broad': { schedule: '' } }, set('dreamer.tasks.verify.schedule', '')), []);
    assert.deepEqual(written({ verify: on }, set(BROAD, '0 2 * * 1')), []);
    assert.deepEqual(written(undefined, set('dreamer.inject_docs', false), set('dreamer.disable', true)), []);
    assert.deepEqual(written({ verify: on }, { path: ['dreamer', 'tasks', 'curate', 'recency_days'], remove: true }), []);
  });
});
