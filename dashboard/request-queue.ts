// The page's requests to the extension service. The service answers 8 open requests at most, and the
// Sidebar asks the same service, so the page keeps 4 open and the others wait here.
export type Reply = { status: number; body: string };

const MOST_OPEN = 4;
/** These go ahead of the reads that wait: the status line, and the Cache view, which is timed. */
const FIRST = /^\/dashboard\/(status$|cache\/)/;
/**
 * A read of the session folders of other tools can be slow. Two are open at most, the list and the steps
 * of one session, so that the other reads keep places.
 */
const SLOW = /^\/dashboard\/cache\/tools(\/|$)/;
const MOST_SLOW = 2;
/** The status line is on screen in every view. */
const EVERY_VIEW = '/dashboard/status';

/** The answer to a read that was never sent, because nothing on screen waits for it any more. */
export const DROPPED: Reply = { status: 0, body: '' };

let wanted: () => boolean = () => true;
/** How often the user left a view. */
let departures = 0;

/** Call it now; what it returns says whether the user has since stayed on the view. */
export const sinceNow = (): (() => boolean) => {
  const before = departures;
  return () => departures === before;
};

/** Runs `request`. A read that it starts, and that has to wait, is sent only if `stillWanted` then holds. */
export const whileWanted = <T>(stillWanted: () => boolean, request: () => T): T => {
  const before = wanted;
  wanted = stillWanted;
  try {
    return request();
  } finally {
    wanted = before;
  }
};

/**
 * For a read that waits for something else before it asks the queue. Call this first: what it returns
 * asks the queue as `whileWanted` said at that moment, and drops the read when a view was left since.
 */
export const askLater = (): (<T>(request: () => T) => T) => {
  const stillWanted = wanted;
  const before = departures;
  return (request) => whileWanted(() => departures === before && stillWanted(), request);
};

type Waiting = {
  path: string;
  query: Record<string, string>;
  /** The body of a write. A write goes ahead of every read, and it is never dropped. */
  body?: string;
  wanted: () => boolean;
  resolve: (reply: Reply | Promise<Reply>) => void;
};

export const createRequestQueue = (
  send: (path: string, query: Record<string, string>) => Promise<Reply>,
  sendWrite: (path: string, body: string) => Promise<Reply> = () => Promise.reject(new Error('This page cannot write')),
) => {
  let open = 0;
  let slow = 0;
  let waiting: Waiting[] = [];

  const next = (): void => {
    while (open < MOST_OPEN) {
      const index = waiting.findIndex((other) => slow < MOST_SLOW || !SLOW.test(other.path));
      if (index < 0) return;
      const entry = waiting.splice(index, 1)[0]!;
      if (!entry.wanted()) {
        entry.resolve(DROPPED);
        continue;
      }
      const isSlow = SLOW.test(entry.path);
      open += 1;
      if (isSlow) slow += 1;
      // A start that throws is a read that failed, and gives its place back like one.
      const reply = new Promise<Reply>((resolve) => resolve(entry.body === undefined ? send(entry.path, entry.query) : sendWrite(entry.path, entry.body)));
      entry.resolve(reply);
      const free = (): void => {
        open -= 1;
        if (isSlow) slow -= 1;
        next();
      };
      reply.then(free, free);
    }
  };

  return {
    /** Sends a write once. It rejects when no answer came. */
    post: (path: string, body: string): Promise<Reply> => new Promise((resolve) => {
      const firstRead = waiting.findIndex((other) => other.body === undefined);
      waiting.splice(firstRead < 0 ? waiting.length : firstRead, 0, { path, query: {}, body, wanted: () => true, resolve });
      next();
    }),
    get: (path: string, query: Record<string, string> = {}): Promise<Reply> => new Promise((resolve) => {
      const entry = { path, query, wanted, resolve };
      const behind = FIRST.test(path) ? waiting.findIndex((other) => other.body === undefined && !FIRST.test(other.path)) : -1;
      if (behind < 0) waiting.push(entry);
      else waiting.splice(behind, 0, entry);
      next();
    }),
    /** The user left the view: what it waits for is not sent. */
    leaveView: (): void => {
      departures += 1;
      const stays = (entry: Waiting) => entry.body !== undefined || entry.path === EVERY_VIEW;
      const left = waiting.filter((entry) => !stays(entry));
      waiting = waiting.filter(stays);
      left.forEach((entry) => entry.resolve(DROPPED));
    },
  };
};
