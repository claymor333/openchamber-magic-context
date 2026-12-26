// A list that arrives in pages. To the page it is one resource; `more` reads the next page.
import type { ReadState } from '../dashboard-shared.js';
import { DROPPED, whileWanted } from './request-queue.js';
import { freshReader, type Failure, type Resource } from './resource.js';

export type PagedData<Item, Body> = {
  state: ReadState;
  items: Item[];
  /** What to ask for next. Null: there is no more. */
  next: string | null;
  truncated: boolean;
  /** The first answer, for what a list says once. */
  body: Body;
};

export type Paged<Item, Body> = Resource<PagedData<Item, Body>> & { more: () => Promise<void> };

type Source<Item, Body extends { state: ReadState }> = {
  request: (next: string | null) => Promise<{ status: number; body: string }>;
  parse: (body: string) => Body | null;
  /** Null: the answer has no list, so the read failed. */
  items: (body: Body) => Item[] | null;
  next: (body: Body, loaded: number) => string | null;
  truncated?: (body: Body) => boolean;
  /** Later pages hold older entries, which go before the ones on screen. */
  prepend?: boolean;
  /** A read takes every page at once, up to this many. */
  pages?: number;
  /** A read after a write takes as many pages as the list has, so that what was selected stays listed. */
  keepPages?: boolean;
  /** After a page arrived and was drawn. */
  loaded?: () => void;
};

export const createPaged = <Item, Body extends { state: ReadState }>(
  source: Source<Item, Body>,
  onChange: () => void,
): Paged<Item, Body> => {
  let generation = 0;
  let loading = false;
  let data: PagedData<Item, Body> | null = null;
  let readAt: Date | null = null;
  let failure: Failure | null = null;
  /** How many pages the list on screen has. */
  let held = 0;

  /** The page after `have`, or the first. A string says why there is none. */
  const read = async (next: string | null, have: PagedData<Item, Body> | null): Promise<PagedData<Item, Body> | Failure | 'unsent'> => {
    const asked = generation;
    let body: Body | null = null;
    try {
      const result = await whileWanted(() => asked === generation, () => source.request(next));
      if (result === DROPPED) return 'unsent';
      if (result.status >= 200 && result.status < 300) body = source.parse(result.body);
    } catch {
      body = null;
    }
    const items = body && (body.state === 'ready' || body.state === 'partial') ? source.items(body) : null;
    if (!body || !items) return body?.state === 'missing' || body?.state === 'unsupported' ? body.state : 'error';
    const all = !have ? items : source.prepend ? [...items, ...have.items] : [...have.items, ...items];
    return {
      state: body.state,
      items: all,
      next: source.next(body, all.length),
      truncated: Boolean(have?.truncated || source.truncated?.(body)),
      body: have?.body ?? body,
    };
  };

  /** `again` is the read after a write. */
  const run = async (more: boolean, again = false): Promise<void> => {
    if (loading || (more && !data?.next)) return;
    loading = true;
    const asked = generation;
    onChange();
    const pages = Math.max(again && source.keepPages ? held : 0, source.pages ?? 1);
    let next = await read(more ? data!.next : null, more ? data : null);
    let taken = 1;
    for (; asked === generation && !more && typeof next !== 'string' && next.next && taken < pages; taken += 1) {
      const further = await read(next.next, next);
      if (typeof further === 'string') {
        // A part of the list is not the list. Keep the last complete one, if there is one.
        next = data || further === 'unsent' ? further : next;
        break;
      }
      next = further;
    }
    if (asked !== generation) return;
    loading = false;
    // Never sent, so there is nothing new and nothing failed.
    if (next === 'unsent') return;
    if (typeof next === 'string') failure = next;
    else {
      data = next;
      held = more ? held + 1 : taken;
      failure = null;
      if (!more) readAt = new Date();
    }
    onChange();
    if (typeof next !== 'string') source.loaded?.();
  };

  let running: Promise<void> | null = null;
  // `run` does nothing while a read is open, and then `running` stays that read.
  const start = (more: boolean, again = false): Promise<void> => {
    if (loading) return Promise.resolve();
    return running = run(more, again);
  };
  const reset = (): void => {
    generation += 1;
    loading = false;
    data = null;
    readAt = null;
    failure = null;
    held = 0;
  };

  return {
    paged: true,
    get data() { return data; },
    get readAt() { return readAt; },
    get failure() { return failure; },
    get loading() { return loading; },
    reload: () => start(false),
    // A return to the view keeps a list in pages, so one that could not be read anew is forgotten.
    reloadFresh: freshReader({ running: () => loading ? running : null, has: () => data !== null, reload: () => start(false, true), generation: () => generation, left: reset }),
    more: () => start(true),
    reset,
  };
};
