/**
 * Says when the notice of old values is due. One failed read is often followed by a good one, so the first
 * failure only asks for one more read, a short time later. The notice is due when that read fails too, or
 * when the values become older than a normal interval and the retry.
 */
export const RETRY_DELAY_MS = 2_000;
/** For the retry itself and the read before it. */
const ANSWER_MS = 3_000;

export type Clock = {
  now: () => number;
  setTimeout: (run: () => void, delay: number) => number;
  clearTimeout: (id: number | undefined) => void;
};

const pageClock = (): Clock => ({
  now: () => Date.now(),
  setTimeout: (run, delay) => window.setTimeout(run, delay),
  clearTimeout: (id) => window.clearTimeout(id),
});

/** `answerMs`: how long the read may take after the retry delay. */
export const readCheck = (interval: number, retry: () => void, redraw: () => void, clock: Clock = pageClock(), answerMs = ANSWER_MS) => {
  let goodAt: number | null = null;
  let failures = 0;
  let due = false;
  let overdue = false;
  let retryTimer: number | undefined;
  let deadline: number | undefined;
  const stop = (): void => {
    clock.clearTimeout(retryTimer);
    clock.clearTimeout(deadline);
    deadline = undefined;
  };
  /** The time that values may still look current: the interval, the retry delay, and the answer. */
  const left = (): number => goodAt === null ? 0 : goodAt + interval + RETRY_DELAY_MS + answerMs - clock.now();
  const arm = (delay: number): void => {
    clock.clearTimeout(deadline);
    deadline = clock.setTimeout(() => { due = true; overdue = true; redraw(); }, delay);
  };
  return {
    get due(): boolean { return due; },
    /** No read answered in the time that values may still look current. */
    get overdue(): boolean { return overdue; },
    /** A read began. After a pause the values are old already, so the read gets the time to answer. */
    started(): void {
      if (goodAt !== null && !due && deadline === undefined) arm(Math.max(answerMs, left()));
    },
    good(): void {
      stop();
      goodAt = clock.now();
      failures = 0;
      due = false;
      overdue = false;
    },
    /** A read that failed, or that left a shown value old. Only the first of a row asks for a retry. */
    failed(): void {
      failures += 1;
      if (failures > 1) {
        stop();
        due = true;
        return;
      }
      retryTimer = clock.setTimeout(retry, RETRY_DELAY_MS);
      clock.clearTimeout(deadline);
      deadline = undefined;
      const time = left();
      // Values that are old already, or none at all, say so now. The retry runs all the same.
      if (time <= 0) due = true;
      else deadline = clock.setTimeout(() => { due = true; redraw(); }, time);
    },
    /** For another session or directory. */
    reset(): void {
      stop();
      goodAt = null;
      failures = 0;
      due = false;
      overdue = false;
    },
  };
};
