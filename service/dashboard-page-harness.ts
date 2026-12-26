// Runs dashboard/main.ts itself on the fake DOM, with a host that a test answers and a clock that it moves.
import { registerHooks } from 'node:module';
import { mock } from 'node:test';
import type { ViewFactory } from '../dashboard/view.js';
import { viewFactories, viewIcons } from '../dashboard/views.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

const module = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`;
const STUBS: Record<string, string> = {
  '@openchamber/sdk': module('export const connectHost = () => globalThis.dashboardHost;'),
  // The tabs as the SDK draws them: a button reports a tab that is not the current one only.
  '@openchamber/sdk/ui': module(`export const applyHostReady = () => {};
export const mountTabs = (root, initial) => {
  globalThis.dashboardTabs = initial;
  let props = initial;
  const paint = () => root.replaceChildren(...props.items.map((item) => {
    const tab = document.createElement('button');
    tab.setAttribute('role', 'tab');
    tab.setAttribute('data-tab', item.id);
    tab.setAttribute('aria-selected', String(item.id === props.activeId));
    tab.append(document.createElement('span'));
    tab.addEventListener('click', () => { if (item.id !== props.activeId) props.onChange(item.id); });
    return tab;
  }));
  paint();
  return { update: (next) => { props = { ...props, ...next }; paint(); } };
};`),
};

registerHooks({
  resolve: (specifier, context, next) => context.parentURL?.includes('/dashboard/main.') && STUBS[specifier]
    ? { url: STUBS[specifier], shortCircuit: true }
    : next(specifier, context),
});

const envelope = { schemaVersion: 1, observedAt: '2026-01-01T00:00:00.000Z', state: 'ready' };
export const card = { id: 'a', harness: 'opencode2', title: 'A session', subagent: false, lastActivity: null, events: 1, busts: 0, ratio: null, neutral: true };
export const sessionList = (...sessions: object[]) => ({ ...envelope, sessions });

/** What the service answers on each route, until a test changes it. */
const defaults = (): Record<string, object> => ({
  '/dashboard/status': { ...envelope, databaseBytes: 1, counts: { memories: 0, compartments: 0, facts: 0, notes: 0 } },
  '/dashboard/projects': { ...envelope, cards: [], truncated: false },
  '/dashboard/cache/sessions': sessionList(card),
  '/dashboard/cache/tools': { ...envelope, sessions: [], unmanaged: 0, absent: [], pendingFiles: 0, pendingBytes: 0, truncated: false },
  '/dashboard/cache/events': { ...envelope, session: 'a', events: [] },
  '/dashboard/logs': { ...envelope, path: '/tmp/x.log', cursor: '1', reset: false, skipped: false, entries: [] },
});

let pages = 0;

/** `view` adds a test view to the page, which then runs from the source, not from the bundle. */
export const openPage = async (view?: ViewFactory) => {
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  installFakeDocument();
  const root = new FakeElement('div');
  const listeners = new Map<string, (event?: unknown) => void>();
  const answers = defaults();
  /** Routes that do not answer before `release`. */
  const held = new Set<string>();
  const failing = new Set<string>();
  const waiting: Array<{ path: string; reply: () => void }> = [];
  let asked: string[] = [];
  /** Every request with its query, and whether the service would have refused it. */
  const requests: Array<{ path: string; query: Record<string, string> }> = [];
  let open = 0;
  let mostOpen = 0;
  let refused = 0;
  let ready: (context: object) => void = () => undefined;
  const fake = {
    focused: false,
    visibilityState: 'visible',
  };
  Object.assign(globalThis.document, {
    documentElement: new FakeElement('html'),
    querySelector: () => root,
    hasFocus: () => fake.focused,
    addEventListener: (type: string, listener: (event?: unknown) => void) => listeners.set(type, listener),
    removeEventListener: () => undefined,
  });
  Object.defineProperty(globalThis.document, 'visibilityState', { get: () => fake.visibilityState });
  Object.assign(globalThis, {
    window: { setInterval: (run: () => void, every: number) => setInterval(run, every), clearInterval: (timer: NodeJS.Timeout) => clearInterval(timer), addEventListener: () => undefined },
    ResizeObserver: class { observe(): void {} },
    CSS: { escape: (value: string) => value },
    dashboardHost: {
      onReady: (listener: (context: object) => void) => { ready = listener; },
      // What OpenChamber keeps for the extension: nothing. Holding 'storage' holds the answer to a read of it.
      storage: {
        get: () => new Promise((resolve) => {
          if (held.has('storage')) waiting.push({ path: 'storage', reply: () => resolve(undefined) });
          else resolve(undefined);
        }),
        set: async () => undefined,
        delete: async () => undefined,
      },
      serviceRequest: ({ path, query = {} }: { path: string; query?: Record<string, string> }) => new Promise((resolve) => {
        asked.push(path);
        requests.push({ path, query });
        open += 1;
        mostOpen = Math.max(mostOpen, open);
        // The service answers 8 open requests at most.
        if (open > 8) {
          open -= 1;
          refused += 1;
          return resolve({ status: 429, body: '{"error":"service-busy"}' });
        }
        // A test gives a function for a route whose answer depends on what was asked for.
        const reply = () => {
          const answer = answers[path] as object | ((query: Record<string, string>) => object);
          open -= 1;
          resolve(failing.has(path) ? { status: 500, body: '{}' } : { status: 200, body: JSON.stringify(typeof answer === 'function' ? answer(query) : answer) });
        };
        if (held.has(path)) waiting.push({ path, reply });
        else reply();
      }),
      dispose: () => undefined,
    },
  });

  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  pages += 1;
  if (view) {
    viewFactories.push(view);
    viewIcons.probe = 'list';
  }
  try {
    await import(`../dashboard/main.${view ? 'ts' : 'js'}?page=${pages}`);
  } finally {
    if (view) viewFactories.pop();
  }

  const found = (focusKey: string) => root.find((element) => element.getAttribute('data-focus') === focusKey)!;
  const tabs = () => root.find((element) => element.className === 'mc-tabs')!;
  const tab = (view: string) => tabs().find((element) => element.getAttribute('data-tab') === view)!;
  return {
    root,
    answers,
    held,
    /** What the page listens for on the document. */
    document: { listener: (type: string) => listeners.get(type) as unknown },
    failing,
    text: () => root.text,
    notice: () => root.find((element) => element.className.startsWith('mc-notice'))!.textContent,
    start: async () => { ready({ locale: 'en', theme: { mode: 'dark' } }); await settle(); },
    /** The routes asked for since the last call, without the status line. */
    asked: () => { const seen = asked.filter((path) => path !== '/dashboard/status'); asked = []; return seen; },
    release: async () => { held.clear(); for (const entry of waiting.splice(0)) entry.reply(); await settle(); },
    /** Answers one held request only, the oldest one or the oldest of a route. The others stay held. */
    step: async (path?: string) => {
      const index = path ? waiting.findIndex((entry) => entry.path === path) : 0;
      if (index >= 0) waiting.splice(index, 1)[0]?.reply();
      await settle();
    },
    holding: () => waiting.length,
    requests: () => requests.splice(0),
    mostOpen: () => mostOpen,
    refused: () => refused,
    find: (focusKey: string) => found(focusKey),
    wait: async (milliseconds: number) => {
      for (let passed = 0; passed < milliseconds; passed += 500) { mock.timers.tick(500); await settle(); }
    },
    open: async (view: string) => { (globalThis as unknown as { dashboardTabs: { onChange: (id: string) => void } }).dashboardTabs.onChange(view); await settle(); },
    tab,
    /**
     * A tab of a narrow page is tapped, or Enter is pressed on it: both click the button. As in a
     * browser, the listeners of the row that capture run before the button's own.
     */
    tapTab: async (view: string) => {
      const row = tabs();
      const button = tab(view);
      const event = { target: button.children[0], preventDefault: () => undefined };
      row.emit('click', event, true);
      button.emit('click', event);
      row.emit('click', event, false);
      await settle();
    },
    click: async (focusKey: string) => { found(focusKey).emit('click'); await settle(); },
    focus: (focused: boolean) => { fake.focused = focused; },
    visible: async (visible: boolean) => { fake.visibilityState = visible ? 'visible' : 'hidden'; listeners.get('visibilitychange')!(); await settle(); },
    close: () => mock.timers.reset(),
  };
};
