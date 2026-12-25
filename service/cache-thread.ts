// Slow reads run on a thread of their own. Their queries are synchronous, and the Cache view asks
// each second, so on the thread of the service they would hold up a Sidebar request.
import { Worker, type MessagePort } from 'node:worker_threads';
import { readCacheEvents, readCacheSessions } from './dashboard-cache.js';
import { asOneRead } from './database-wait.js';
import type { CacheReads } from './dashboard-routes.js';

/** What the service starts its second thread with, so that the entry file serves reads there. */
export const CACHE_THREAD = 'magic-context-cache-reads';

export const directCacheReads: Pick<CacheReads, 'sessions' | 'events'> = {
  sessions: (paths, subagents, window, harness) => readCacheSessions(paths, subagents, window, harness),
  events: (paths, sessionId, window) => readCacheEvents(paths, sessionId, window),
};

type Ask = { id: number; kind: keyof CacheReads; args: unknown[] };
/** No body: the read failed. */
type Answer = { id: number; body?: object };

/** The side of the second thread. */
export const serveCacheReads = (port: MessagePort, reads: CacheReads): void => {
  port.on('message', ({ id, kind, args }: Ask) => {
    void asOneRead(() => (reads[kind] as (...values: unknown[]) => Promise<object>)(...args))
      .then((body) => port.postMessage({ id, body }), () => port.postMessage({ id }));
  });
};

/** The side of the service. `entry` is the file that calls `serveCacheReads` on the second thread. */
export const createThreadedCacheReads = (entry: URL): CacheReads => {
  const waiting = new Map<number, { resolve: (body: object) => void; reject: (error: Error) => void }>();
  let thread: Worker | null = null;
  let asked = 0;

  const settle = (worker: Worker, { id, body }: Answer): void => {
    const request = waiting.get(id);
    waiting.delete(id);
    // An idle thread must not keep the process alive.
    if (!waiting.size) worker.unref();
    if (body) request?.resolve(body);
    else request?.reject(new Error('cache read failed'));
  };
  const start = (): Worker => {
    const worker = new Worker(entry, { workerData: CACHE_THREAD });
    // A stopped thread fails its reads, and the next read starts another one.
    const stopped = (): void => {
      if (thread !== worker) return;
      thread = null;
      for (const request of waiting.values()) request.reject(new Error('cache thread stopped'));
      waiting.clear();
    };
    worker.on('message', (answer: Answer) => settle(worker, answer));
    worker.on('error', stopped);
    worker.on('exit', stopped);
    return worker;
  };
  const ask = <T>(kind: keyof CacheReads, args: unknown[]): Promise<T> => new Promise((resolve, reject) => {
    thread ??= start();
    thread.ref();
    asked += 1;
    waiting.set(asked, { resolve: resolve as (body: object) => void, reject });
    thread.postMessage({ id: asked, kind, args } satisfies Ask);
  });

  return {
    sessions: (...args) => ask('sessions', args),
    events: (...args) => ask('events', args),
    route: (...args) => ask('route', args),
  };
};
