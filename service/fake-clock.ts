// A clock with timers that a test moves forward.
export const fakeClock = () => {
  let time = 1_000_000;
  let ids = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
    now: () => time,
    setTimeout: (run: () => void, delay: number): number => { ids += 1; timers.set(ids, { at: time + delay, run }); return ids; },
    clearTimeout: (id: number | undefined): void => { if (id !== undefined) timers.delete(id); },
    advance: (ms: number): void => {
      const end = time + ms;
      for (;;) {
        const next = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        time = next[1].at;
        next[1].run();
      }
      time = end;
    },
  };
};
