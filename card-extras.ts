// The values of the card that the built-in card has too: the cost and the repository. Each has its own read, so
// that a slow or a failed one holds nothing else back. The rules of old values are those of the card.
import { readCheck } from './read-check.js';
import { parseRepository, parseSessionCost, type Repository, type SessionCost } from './shared.js';
import { whenShown } from './when-shown.js';

export type CardExtras = { cost: SessionCost | null; repository: Repository | null; old: boolean };

type Request = (path: '/cost' | '/repository', sessionId: string) => Promise<{ status: number; body: string }>;
/** The service ends a repository read after about 8 seconds, so a good answer can take that long. */
const REPOSITORY_ANSWER_MS = 10_000;
/** `kept`: a shown value is from an earlier read. */
type Merged<Value> = { value: Value | null; failed: boolean; kept: boolean };

const source = <Value extends { sessionId: string }>({ interval, answerMs, load, merge, shows, changed }: {
  interval: number;
  answerMs?: number;
  load: (sessionId: string) => Promise<Value | null>;
  merge: (previous: Value | null, next: Value) => Merged<Value>;
  shows: (value: Value | null) => boolean;
  changed: () => void;
}) => {
  let sessionId: string | null = null;
  let generation = 0;
  let state: Merged<Value> = { value: null, failed: false, kept: false };
  let inFlight = false;
  const check = readCheck(interval, () => { retry(); }, changed, undefined, answerMs);

  const read = async (): Promise<void> => {
    if (inFlight || !sessionId || document.visibilityState !== 'visible') return;
    inFlight = true;
    check.started();
    const requested = { generation, sessionId };
    const next = await load(requested.sessionId).catch(() => null);
    inFlight = false;
    // A late answer belongs to a session that is no longer open.
    if (requested.generation !== generation) {
      void read();
      return;
    }
    state = next?.sessionId === requested.sessionId ? merge(state.value, next) : { value: state.value, failed: true, kept: shows(state.value) };
    if (state.failed) check.failed();
    else check.good();
    changed();
  };
  const retry = whenShown(() => { void read(); });

  return {
    read,
    reset(next: string | null): void {
      sessionId = next;
      generation += 1;
      state = { value: null, failed: false, kept: false };
      check.reset();
    },
    value: (): Value | null => state.value,
    old: (): boolean => check.due && ((state.failed && state.kept) || (check.overdue && shows(state.value))),
  };
};

const mergeCost = (previous: SessionCost | null, next: SessionCost): Merged<SessionCost> => next.state === 'ready'
  ? { value: next, failed: false, kept: false }
  : { value: previous, failed: true, kept: previous !== null && previous.total !== null };

/** A Git read that failed in part keeps what it has not got. */
const mergeRepository = (previous: Repository | null, next: Repository): Merged<Repository> => {
  if (!next.failed) return { value: next, failed: false, kept: false };
  if (!previous?.repository) return { value: next, failed: true, kept: false };
  if (!next.repository) return { value: previous, failed: true, kept: true };
  const value = { ...next };
  let kept = false;
  const keep = <Name extends 'project' | 'branch' | 'ahead' | 'behind' | 'changes'>(name: Name): void => {
    if (value[name] !== null || previous[name] === null) return;
    value[name] = previous[name];
    kept = true;
  };
  keep('project');
  keep('branch');
  // The counts of one branch say nothing of another.
  if (value.branch === previous.branch) {
    keep('ahead');
    keep('behind');
  }
  keep('changes');
  return { value, failed: true, kept };
};

/** `changed` is called when the page has to draw again. */
export const createCardExtras = (interval: number, request: Request, changed: () => void) => {
  const load = <Value>(path: '/cost' | '/repository', parse: (body: string) => Value | null) => async (sessionId: string): Promise<Value | null> => {
    const result = await request(path, sessionId);
    return result.status >= 200 && result.status < 300 ? parse(result.body) : null;
  };
  const cost = source({ interval, changed, load: load('/cost', parseSessionCost), merge: mergeCost, shows: (value) => value !== null && value.total !== null });
  const repository = source({ interval, answerMs: REPOSITORY_ANSWER_MS, changed, load: load('/repository', parseRepository), merge: mergeRepository, shows: (value) => value?.repository === true });
  let key = '';
  return {
    /** The session and the directory that are open. Another one forgets the values. */
    show(sessionId: string | null, directory: string | null): void {
      const next = JSON.stringify([sessionId, directory]);
      if (next === key) return;
      key = next;
      cost.reset(sessionId);
      repository.reset(sessionId);
    },
    read(): void {
      void cost.read();
      void repository.read();
    },
    values: (): CardExtras => ({ cost: cost.value(), repository: repository.value(), old: cost.old() || repository.old() }),
  };
};
