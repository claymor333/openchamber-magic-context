// What the parts of an opened session share. Each part is one file and one entry in `controller-session.ts`.
import type { Compartments, SessionDetail } from '../dashboard-records-shared.js';
import type { ReadState } from '../dashboard-shared.js';
import type { Locale } from '../command-view.js';
import { copy } from './copy.js';
import { node } from './dom.js';
import type { Paged } from './paged.js';
import type { Failure, Resource } from './resource.js';
import type { Page } from './view.js';

export type Detail = NonNullable<SessionDetail['session']>;

export type PartContext = {
  page: Page;
  session: string;
  /** The read behind `detail`, for the parts that show only what it holds. */
  header: Resource<{ state: ReadState }>;
  /** Null until the header was read, or when there is no such session. */
  detail: () => Detail | null;
  /** The compartments of the session, which two parts show. */
  compartments: Paged<NonNullable<Compartments['compartments']>[number], Compartments>;
};

export type SessionPart = {
  id: string;
  label: () => string;
  /** What the part reads. Nothing is read before the part is opened. */
  resources: () => Resource<{ state: ReadState }>[];
  /** A strip between the header card and the content. */
  strip?: () => HTMLElement | null;
  render: () => HTMLElement[];
  /** Called when the user selects another part. A part with conversation text forgets it here. */
  hide?: () => void;
  /** Forgets everything that the part read. */
  leave: () => void;
};

export type SessionPartFactory = (context: PartContext) => SessionPart;

export const failureText = (failure: Failure, locale: Locale): string =>
  failure === 'missing' ? copy[locale].missing : failure === 'unsupported' ? copy[locale].unsupported : copy[locale].unavailable;

export const emptyState = (icon: string, text: string): HTMLElement => {
  const element = node('div', 'empty-state');
  element.append(node('span', 'empty-state-icon', icon), node('span', '', text));
  return element;
};

/** What stands where the data will be. Null: the data is there. */
export const waiting = (resource: Resource<{ state: ReadState }>, locale: Locale): HTMLElement[] | null => {
  if (resource.data) return null;
  if (resource.failure) return [node('div', 'empty-state', failureText(resource.failure, locale))];
  return [node('div', 'empty-state', copy[locale].sessionLoading)];
};
