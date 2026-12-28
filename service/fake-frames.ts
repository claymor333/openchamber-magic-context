// Animation frames that a test draws by hand. A hidden page gets none.
export const fakeFrames = () => {
  let queue: Array<() => void> = [];
  let hidden = false;
  return {
    request: (run: () => void): number => { queue.push(run); return queue.length; },
    draw: (): void => {
      if (hidden) return;
      const due = queue;
      queue = [];
      for (const run of due) run();
    },
    hide: (): void => { hidden = true; },
    show: (): void => { hidden = false; },
    pending: (): number => queue.length,
  };
};
