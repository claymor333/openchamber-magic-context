// The page's side of editing: whether it is allowed, one way to write, and what to say after it.
import { GUEST_REQUEST_BODY_MAX } from '@openchamber/sdk';
import type { Locale } from '../command-view.js';
import { editingSchema, writeCodeSchema, type EditingDto, type WriteCode } from '../dashboard-editing-shared.js';
import { parseDto } from '../dashboard-shared.js';
import { copy } from './copy.js';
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
      // OpenChamber sends no longer body.
      if (text.length > GUEST_REQUEST_BODY_MAX) return { kind: 'refused', code: 'too-large' };
      let result: WriteResult;
      try {
        result = resultOf(await post(`/dashboard/write/${name}`, text));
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
