// Text that the user typed and did not save. While there is some, OpenChamber asks before it closes
// the page. A view keeps a text under a key of its own, so that a redraw can put it back.
export type Drafts = {
  get: (key: string) => string | undefined;
  set: (key: string, text: string) => void;
  /** The text is saved, or given up. */
  clear: (key: string) => void;
};

export const createDrafts = (report: (dirty: boolean) => void): Drafts => {
  const texts = new Map<string, string>();
  return {
    get: (key) => texts.get(key),
    set: (key, text) => {
      const first = texts.size === 0;
      texts.set(key, text);
      if (first) report(true);
    },
    clear: (key) => {
      if (texts.delete(key) && texts.size === 0) report(false);
    },
  };
};
