import type { HostClient } from '@openchamber/sdk';
import type { Locale } from '../command-view.js';
import type { Drafts } from './drafts.js';
import type { Editing } from './editing.js';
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
  /** Called when the user opens another view, or this one again. */
  leave?: () => void;
  /** The read on the timer, when it is less than a read of everything the view shows. */
  poll?: () => Promise<void>;
  render: () => void;
  /** The style sheet of this view. The page adds it once. */
  styles?: string;
};

/** What the page gives each view. */
export type Page = {
  get: (path: string, query?: Record<string, string>) => Promise<{ status: number; body: string }>;
  /** What OpenChamber keeps for the extension. A page frame has no browser storage of its own. */
  storage: Pick<HostClient['storage'], 'get' | 'set' | 'delete'>;
  locale: () => Locale;
  /** Has the host open a web page. */
  openUrl: (url: string) => void;
  /** OpenChamber's model picker, or null or absent where the host has none. Answers null when closed. */
  picker?: () => ((current: string) => Promise<string | null>) | null;
  /** Draws the open view again, with its read time. */
  render: () => void;
  /** Reads everything that a view shows now. */
  load: (view: View) => Promise<void>;
  /**
   * Whether editing is allowed, and the only way to write. A view with editing controls puts
   * `editing.state` last in its `resources()`, so that the page reads the setting with the view.
   */
  editing: Editing;
  /** Text that the user typed and did not save yet. */
  drafts: Drafts;
};

export type ViewFactory = (page: Page) => View;
