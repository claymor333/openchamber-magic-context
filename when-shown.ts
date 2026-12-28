/**
 * Runs a periodic read only while the frame is drawn. OpenChamber keeps a closed panel, a drawer that is
 * slid away and a section behind a page mounted, and their document stays "visible". The browser draws no
 * animation frames for such a frame, so the read waits for the next one and runs as soon as it shows.
 */
export type Frames = {
  request: ((run: () => void) => unknown) | undefined;
  now: () => number;
};

/** A read that waited longer than this for its frame comes from a frame that was out of sight. */
const LATE_MS = 500;

const pageFrames = (): Frames => ({
  request: typeof window.requestAnimationFrame === 'function' ? (run) => window.requestAnimationFrame(run) : undefined,
  now: () => Date.now(),
});

export const whenShown = (read: (late: boolean) => void, frames: Frames = pageFrames()): (() => void) => {
  // Until a first frame came, nothing says whether this browser draws one: a shown panel must not stop.
  let drawn = false;
  let waiting = false;
  frames.request?.(() => { drawn = true; });
  return () => {
    const request = frames.request;
    if (!request || !drawn) {
      read(false);
      return;
    }
    if (waiting) return;
    waiting = true;
    const asked = frames.now();
    request(() => {
      waiting = false;
      read(frames.now() - asked > LATE_MS);
    });
  };
};
