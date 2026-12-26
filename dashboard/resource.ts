// One read of one view. A failed read keeps the last good data and says why it is old.
import type { ReadState } from '../dashboard-shared.js';
import { DROPPED, sinceNow, whileWanted } from './request-queue.js';

export type Failure = 'missing' | 'unsupported' | 'error';

export type Resource<T> = {
  readonly data: T | null;
  /** When the data on screen was read. */
  readonly readAt: Date | null;
  readonly failure: Failure | null;
  readonly loading: boolean;
  /** A list in pages, of which another read would give the first only. */
  readonly paged?: true;
  reload: () => Promise<void>;
  /**
   * For after a write. A read that is open may have started before the write, and `reload` does
   * nothing while one is open; this reads once more after it.
   */
  reloadFresh: () => Promise<void>;
  /** Forgets the data, for example when another session is selected. */
  reset: () => void;
};

/**
 * The `reloadFresh` of a resource. `running` is the open read, or null. A follow-up is dropped like
 * any waiting read: by a reset, and when the user left the view; `left` then says what to forget.
 * With no read open, only a resource that `has` data is read again: an emptied one is not on screen,
 * and a read would put its text back.
 */
export const freshReader = ({ running, has, reload, generation, left = () => undefined }: {
  running: () => Promise<void> | null;
  has: () => boolean;
  reload: () => Promise<void>;
  generation: () => number;
  left?: () => void;
}): (() => Promise<void>) => {
  let waiting: { asked: number; done: Promise<void> } | null = null;
  return () => {
    if (!running()) return has() ? reload() : Promise.resolve();
    const asked = generation();
    if (waiting?.asked === asked) return waiting.done;
    const stayed = sinceNow();
    const follow = async (): Promise<void> => {
      // What a finished read starts by itself, such as the next page, goes first.
      for (let read = running(); read; read = running()) await read;
      if (generation() !== asked) return;
      // A later write needs its own read.
      waiting = null;
      if (stayed()) await reload();
      else left();
    };
    const done = follow();
    waiting = { asked, done };
    return done;
  };
};

export const createResource = <T extends { state: ReadState }>(
  request: () => Promise<{ status: number; body: string }>,
  parse: (body: string) => T | null,
  onChange: () => void = () => undefined,
): Resource<T> => {
  let generation = 0;
  let loading = false;
  let data: T | null = null;
  let readAt: Date | null = null;
  let failure: Failure | null = null;

  let running: Promise<void> | null = null;

  const read = async (): Promise<void> => {
    loading = true;
    const asked = generation;
    onChange();
    let next: T | null = null;
    try {
      const result = await whileWanted(() => asked === generation, request);
      if (result === DROPPED) {
        // Never sent, so there is nothing new and nothing failed.
        if (asked === generation) loading = false;
        return;
      }
      if (result.status >= 200 && result.status < 300) next = parse(result.body);
    } catch {
      next = null;
    }
    if (asked !== generation) return;
    loading = false;
    if (next && (next.state === 'ready' || next.state === 'partial')) {
      data = next;
      readAt = new Date();
      failure = null;
    } else {
      failure = next?.state === 'missing' || next?.state === 'unsupported' ? next.state : 'error';
    }
    onChange();
  };
  const reload = (): Promise<void> => loading ? Promise.resolve() : (running = read());

  return {
    get data() { return data; },
    get readAt() { return readAt; },
    get failure() { return failure; },
    get loading() { return loading; },
    reload,
    reloadFresh: freshReader({ running: () => loading ? running : null, has: () => data !== null, reload, generation: () => generation }),
    reset: () => {
      generation += 1;
      loading = false;
      data = null;
      readAt = null;
      failure = null;
    },
  };
};
