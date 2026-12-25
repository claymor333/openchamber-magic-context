// The page's requests to the extension service. The service answers 8 open requests at most, and the
// Sidebar asks the same service, so the page keeps 4 open and the others wait here.
export type Reply = { status: number; body: string };

const MOST_OPEN = 4;
/** These go ahead of the reads that wait: the status line, and the Cache view, which is timed. */
const FIRST = /^\/dashboard\/(status$|cache\/)/;
/** The status line is on screen in every view. */
const EVERY_VIEW = '/dashboard/status';

/** The answer to a read that was never sent, because nothing on screen waits for it any more. */
export const DROPPED: Reply = { status: 0, body: '' };

let wanted: () => boolean = () => true;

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

type Waiting = {
  path: string;
  query: Record<string, string>;
  wanted: () => boolean;
  resolve: (reply: Reply | Promise<Reply>) => void;
};

export const createRequestQueue = (send: (path: string, query: Record<string, string>) => Promise<Reply>) => {
  let open = 0;
  let waiting: Waiting[] = [];

  const next = (): void => {
    while (open < MOST_OPEN && waiting.length) {
      const entry = waiting.shift()!;
      if (!entry.wanted()) {
        entry.resolve(DROPPED);
        continue;
      }
      open += 1;
      // A start that throws is a read that failed, and gives its place back like one.
      const reply = new Promise<Reply>((resolve) => resolve(send(entry.path, entry.query)));
      entry.resolve(reply);
      const free = (): void => {
        open -= 1;
        next();
      };
      reply.then(free, free);
    }
  };

  return {
    get: (path: string, query: Record<string, string> = {}): Promise<Reply> => new Promise((resolve) => {
      const entry = { path, query, wanted, resolve };
      const behind = FIRST.test(path) ? waiting.findIndex((other) => !FIRST.test(other.path)) : -1;
      if (behind < 0) waiting.push(entry);
      else waiting.splice(behind, 0, entry);
      next();
    }),
    /** The user left the view: what it waits for is not sent. */
    leaveView: (): void => {
      const left = waiting.filter((entry) => entry.path !== EVERY_VIEW);
      waiting = waiting.filter((entry) => entry.path === EVERY_VIEW);
      left.forEach((entry) => entry.resolve(DROPPED));
    },
  };
};
