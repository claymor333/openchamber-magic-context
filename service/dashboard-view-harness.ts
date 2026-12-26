// Runs one view of the dashboard page on the fake DOM, with a service that a test answers.
import { createDrafts } from '../dashboard/drafts.js';
import { createEditing } from '../dashboard/editing.js';
import type { Page, View, ViewFactory } from '../dashboard/view.js';
import { FakeElement, installFakeDocument } from './fake-dom.js';

export type Ask = { path: string; query: Record<string, string> };
type Reply = { status: number; body: string };

export const envelope = { schemaVersion: 1, observedAt: '2026-01-01T00:00:00.000Z', state: 'ready' };

const observers: Array<{ callback: (entries: Array<{ isIntersecting: boolean }>) => void; target: unknown; visible: boolean }> = [];

/** Whether the end of a list is on screen. An observer reports it when it starts and when it changes. */
let endVisible = false;

class FakeObserver {
  /** The options of the last observer, which say how far ahead of the screen it looks. */
  static options: object | undefined;
  private entry: (typeof observers)[number];

  constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void, options?: object) {
    FakeObserver.options = options;
    this.entry = { callback, target: null, visible: false };
  }

  observe(target: unknown): void {
    this.entry.target = target;
    if (!observers.includes(this.entry)) observers.push(this.entry);
    queueMicrotask(() => { if (observers.includes(this.entry)) this.entry.callback([{ isIntersecting: endVisible }]); });
  }

  unobserve(): void {}

  disconnect(): void {
    const index = observers.indexOf(this.entry);
    if (index >= 0) observers.splice(index, 1);
  }
}

export const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 8; turn += 1) await new Promise((resolve) => setImmediate(resolve));
};

export const observerOptions = (): object | undefined => FakeObserver.options;

/**
 * `answer` gives the body for a request, or null for a failed read; a promise delays that one
 * answer. A test that sets `hold` answers later, with `release`. `kept` is what OpenChamber keeps for the extension; null is a host that
 * refuses.
 */
export const openView = async (
  factory: ViewFactory, answer: (ask: Ask) => object | null, kept: Map<string, unknown> | null = new Map(), extra: Partial<Page> = {},
) => {
  installFakeDocument();
  observers.length = 0;
  endVisible = false;
  Object.assign(globalThis, { IntersectionObserver: FakeObserver, CSS: { escape: (value: string) => value } });
  const asked: Ask[] = [];
  const held: Array<() => void> = [];
  let holding: boolean | string = false;
  let view: View;
  /** True after `leave`: the page draws the open view only, so a left view is not drawn again. */
  let left = false;
  /** What the page told OpenChamber last. */
  let unsaved = false;
  const draw = () => { if (!left) view?.render(); };
  /** The writes that the page sent, and what the service answers to the next ones. */
  const posted: Array<{ path: string; body: string }> = [];
  const writing = { reply: { status: 200, body: '{"done":true}' }, wait: null as Promise<void> | null };
  const page: Page = {
    editing: createEditing({
      get: (path) => page.get(path),
      post: async (path, body) => { posted.push({ path, body }); await writing.wait; return writing.reply; },
      onChange: draw,
    }),
    drafts: createDrafts((dirty) => { unsaved = dirty; }),
    get: (path, query = {}) => new Promise<Reply>((resolve) => {
      asked.push({ path, query });
      const send = (body: object | null) => resolve(body ? { status: 200, body: JSON.stringify(body) } : { status: 500, body: '' });
      const reply = () => {
        const body = answer({ path, query });
        if (body instanceof Promise) void body.then(send);
        else send(body);
      };
      if (holding === true || holding === path) held.push(reply);
      else reply();
    }),
    storage: {
      get: async (key) => { if (!kept) throw new Error('UNSUPPORTED'); return kept.get(key) as never; },
      set: async (key, value) => { if (!kept) throw new Error('UNSUPPORTED'); await kept.set(key, value); },
      delete: async (key) => { if (!kept) throw new Error('UNSUPPORTED'); await kept.delete(key); },
    },
    locale: () => 'en',
    render: draw,
    openUrl: () => undefined,
    load: async (target) => { await Promise.all(target.resources().map((resource) => resource.reload())); },
    ...extra,
  };
  view = factory(page);
  view.render();
  await page.load(view);
  await settle();

  const root = () => view.element as unknown as FakeElement;
  const visible = (element: FakeElement): FakeElement[] => element.hidden ? [] : [element, ...element.children.flatMap(visible)];
  const all = () => visible(root());
  const byFocus = (key: string) => all().find((element) => element.getAttribute('data-focus') === key);
  const byClass = (name: string) => all().filter((element) => element.className.split(' ').includes(name));
  return {
    view,
    /** The user opens another view. */
    leave: () => {
      left = true;
      view.leave?.();
    },
    root,
    posted,
    unsaved: () => unsaved,
    writing,
    byFocus,
    byClass,
    byTag: (name: string) => all().filter((element) => element.tagName === name),
    /** The text that is on screen. */
    text: () => all().map((element) => element.textContent).filter(Boolean).join(' '),
    /** The requests since the last call. */
    asked: () => asked.splice(0),
    click: async (key: string) => {
      const element = byFocus(key);
      if (!element) throw new Error(`No control ${key} on screen`);
      element.emit('click');
      await settle();
    },
    /** With a path, only its requests wait. */
    hold: (only: string | true = true) => { holding = only; },
    release: async () => { holding = false; for (const reply of held.splice(0)) reply(); await settle(); },
    /** The user scrolls the end of the list into view, or away from it. */
    scrollToEnd: async (shown = true) => {
      endVisible = shown;
      for (const observer of [...observers]) observer.callback([{ isIntersecting: shown }]);
      await settle();
    },
  };
};
