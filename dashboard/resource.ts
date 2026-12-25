// One read of one view. A failed read keeps the last good data and says why it is old.
import type { ReadState } from '../dashboard-shared.js';
import { DROPPED, whileWanted } from './request-queue.js';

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
  /** Forgets the data, for example when another session is selected. */
  reset: () => void;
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

  return {
    get data() { return data; },
    get readAt() { return readAt; },
    get failure() { return failure; },
    get loading() { return loading; },
    reload: async () => {
      if (loading) return;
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
    },
    reset: () => {
      generation += 1;
      loading = false;
      data = null;
      readAt = null;
      failure = null;
    },
  };
};
