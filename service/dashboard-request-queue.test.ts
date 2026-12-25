import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createRequestQueue, type Reply } from '../dashboard/request-queue.js';

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const paths = (count: number) => Array.from({ length: count }, (_, index) => `/read/${index + 1}`);

/** A queue whose requests a test answers, and the outcome of each read that it was asked for. */
const queueOf = (start: (path: string) => void = () => undefined) => {
  const sent: string[] = [];
  const open: Array<{ resolve: (reply: Reply) => void; reject: (error: Error) => void }> = [];
  const queue = createRequestQueue((path) => {
    sent.push(path);
    start(path);
    return new Promise<Reply>((resolve, reject) => { open.push({ resolve, reject }); });
  });
  const outcomes: Record<string, string> = {};
  const ask = (path: string): void => {
    queue.get(path).then(() => { outcomes[path] = 'answered'; }, (error: Error) => { outcomes[path] = error.message; });
  };
  return { sent, open, outcomes, ask };
};

describe('the request queue', () => {
  test('gives the places of four rejected requests to the reads that wait', async () => {
    const { sent, open, outcomes, ask } = queueOf();
    paths(5).forEach(ask);
    assert.deepEqual(sent, paths(4));
    open.splice(0).forEach((request) => request.reject(new Error('timeout')));
    await settle();
    assert.deepEqual(sent, paths(5));
    open[0]!.resolve({ status: 200, body: '{}' });
    await settle();
    assert.deepEqual(outcomes, { '/read/1': 'timeout', '/read/2': 'timeout', '/read/3': 'timeout', '/read/4': 'timeout', '/read/5': 'answered' });
  });

  test('keeps its places when the start of a request throws', async () => {
    const { sent, outcomes, ask } = queueOf((path) => { if (Number(path.at(-1)) <= 4) throw new Error('no host'); });
    paths(8).forEach(ask);
    await settle();
    assert.deepEqual(sent, paths(8), 'the reads after the four that threw are sent');
    assert.deepEqual(outcomes, { '/read/1': 'no host', '/read/2': 'no host', '/read/3': 'no host', '/read/4': 'no host' });
  });

  test('goes on when the start of a request that waited throws', async () => {
    const { sent, open, outcomes, ask } = queueOf((path) => { if (path === '/read/5') throw new Error('no host'); });
    paths(6).forEach(ask);
    open[0]!.resolve({ status: 200, body: '{}' });
    await settle();
    assert.deepEqual(sent, paths(6));
    assert.equal(outcomes['/read/5'], 'no host');
  });
});
