import type { Resource } from './resource.js';

export type View = {
  id: string;
  label: () => string;
  /** The page keeps this element while the view is open and lets `render` fill it. */
  element: HTMLElement;
  /** What the view reads now. The first one gives the "read at" time. */
  resources: () => Resource<{ state: string }>[];
  /** Null: the view reads on open and on Refresh only. */
  refreshMs: number | null;
  paused?: () => boolean;
  render: () => void;
};
