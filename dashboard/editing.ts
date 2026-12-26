// The page's side of editing: whether it is allowed, one way to write, and what to say after it.
import { GUEST_REQUEST_BODY_MAX } from '@openchamber/sdk';
import type { Locale } from '../command-view.js';
import { editingSchema, writeCodeSchema, type EditingDto, type WriteCode } from '../dashboard-editing-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { copy } from './copy.js';
import { append, button, node } from './dom.js';
import { createResource, type Resource } from './resource.js';

export type WriteResult =
  | { kind: 'done' }
  /** Nothing was changed. */
  | { kind: 'refused'; code: WriteCode }
  /** No answer came, or one that says nothing: the change may or may not be there. */
  | { kind: 'unknown' };

export type Editing = {
  state: Resource<EditingDto>;
  /** True only after the service said so. */
  allowed: () => boolean;
  /** `name` is a registered write of the service. The request is sent once and never again. */
  write: (name: string, body: object) => Promise<WriteResult>;
};

/** Statuses that say that the write did not run. */
const NOT_SENT = [401, 404];

/**
 * What OpenChamber and the service carry: the SDK takes so many characters, OpenChamber 80 KB for
 * the request that holds the body as a JSON string, and the service 64 KiB for the body itself.
 */
const MAX_REQUEST_BYTES = 80 * 1024;
const MAX_BODY_BYTES = 64 * 1024;
const bytesOf = (text: string): number => new TextEncoder().encode(text).length;
const fits = (path: string, body: string): boolean => body.length <= GUEST_REQUEST_BODY_MAX
  && bytesOf(body) <= MAX_BODY_BYTES
  // OpenChamber adds the id of the viewer, of 128 characters at most.
  && bytesOf(JSON.stringify({ method: 'POST', path, body, viewerId: 'x'.repeat(128) })) <= MAX_REQUEST_BYTES;

const resultOf = ({ status, body }: { status: number; body: string }): WriteResult => {
  let answer: { done?: unknown; error?: unknown } = {};
  try {
    answer = JSON.parse(body) ?? {};
  } catch {
    // Says nothing.
  }
  if (status === 200) return answer.done === true ? { kind: 'done' } : { kind: 'unknown' };
  const code = writeCodeSchema.safeParse(answer.error);
  if (code.success) return { kind: 'refused', code: code.data };
  return NOT_SENT.includes(status) ? { kind: 'refused', code: 'unavailable' } : { kind: 'unknown' };
};

export const createEditing = ({ get, post, onChange }: {
  get: (path: string) => Promise<{ status: number; body: string }>;
  post: (path: string, body: string) => Promise<{ status: number; body: string }>;
  onChange: () => void;
}): Editing => {
  const read = createResource(() => get('/dashboard/editing'), (body) => parseDto(editingSchema, body), onChange);
  // A view lists this among what it reads. A failed read here must not mark the view as old: the
  // view itself was read, and without the setting it shows no controls.
  const state: Resource<EditingDto> = {
    get data() { return read.data; },
    get readAt() { return read.readAt; },
    failure: null,
    loading: false,
    reload: () => read.reload(),
    reloadFresh: () => read.reloadFresh(),
    reset: () => read.reset(),
  };
  return {
    state,
    allowed: () => state.data?.editing === true,
    write: async (name, body) => {
      const text = JSON.stringify(body);
      const path = `/dashboard/write/${name}`;
      // A longer request would not arrive, and its answer would not say why.
      if (!fits(path, text)) return { kind: 'refused', code: 'too-large' };
      let result: WriteResult;
      try {
        result = resultOf(await post(path, text));
      } catch {
        result = { kind: 'unknown' };
      }
      // The setting may be off by now.
      void state.reloadFresh();
      return result;
    },
  };
};

/** What to tell the user after a write. Null when it is done. */
export const writeMessage = (result: WriteResult, locale: Locale): string | null => {
  if (result.kind === 'done') return null;
  return copy[locale][result.kind === 'refused' ? `write_${result.code}` as const : 'write_unknown'];
};

/**
 * The write that runs for one tab of a project, `none` when there is none. It is kept for the page,
 * as entry-writes.ts keeps its own, so that a project that is closed and opened again knows of it.
 * `reread` is what the tab on screen does when a write ends that an earlier one of it sent.
 */
export type Running<T> = { write: T; reread: (() => void) | null };
export const runningWrites = <T>(none: T) => {
  const pages = new WeakMap<object, Map<string, Running<T>>>();
  return (page: object, project: string): Running<T> => {
    const projects = pages.get(page) ?? new Map<string, Running<T>>();
    pages.set(page, projects);
    const running = projects.get(project) ?? { write: none, reread: null };
    projects.set(project, running);
    return running;
  };
};

/**
 * Stands where unsaved changes cannot be shown where they are edited, with a way to give them up.
 * The button goes with them, so the focus moves to the control `next`, which stays. It must be one
 * that a narrow page shows too, which the menu at the left is not.
 */
export const unsavedNotice = (locale: Locale, next: string, discard: () => void, busy = false): HTMLElement => {
  const giveUp = button('btn sm', copy[locale].configDiscard, 'unsaved-discard', () => {
    // A write that is refused would leave nothing of what it sent.
    if (busy) return;
    discard();
    document.body.querySelector<HTMLElement>(`[data-focus="${next}"]`)?.focus({ preventScroll: true });
  });
  if (busy) giveUp.setAttribute('aria-disabled', 'true');
  return append(node('div', 'mc-unsaved'), node('p', 'note', copy[locale].unsavedKept), append(node('div'), giveUp));
};
