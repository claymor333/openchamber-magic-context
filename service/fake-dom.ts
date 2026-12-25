// The few DOM members that the dashboard views use, for tests. It has no HTML parsing at all.
export class FakeElement {
  readonly tagName: string;
  className = '';
  textContent = '';
  value = '';
  hidden = false;
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  listeners = new Map<string, Array<(event: unknown) => void>>();
  style: Record<string, string> & { setProperty?: (name: string, value: string) => void } = {};

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  append(...children: FakeElement[]): void {
    this.children.push(...children);
  }

  replaceChildren(...children: FakeElement[]): void {
    this.children = [...children];
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  focus(): void {
    Object.assign((globalThis as unknown as { document: object }).document, { activeElement: this });
  }

  contains(element: unknown): boolean {
    return this.findAll((candidate) => candidate === element).length > 0;
  }

  querySelectorAll(): FakeElement[] {
    return [];
  }

  /** Only the selector of a focus key, which is how the page finds a control again. */
  querySelector(selector = ''): FakeElement | null {
    const key = /^\[data-focus="(.*)"\]$/.exec(selector)?.[1];
    return key === undefined ? null : this.find((element) => element.getAttribute('data-focus') === key) ?? null;
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.set(type, [...this.listeners.get(type) ?? [], listener]);
  }

  emit(type: string, event: unknown = { preventDefault: () => undefined }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  find(match: (element: FakeElement) => boolean): FakeElement | undefined {
    return this.findAll(match)[0];
  }

  findAll(match: (element: FakeElement) => boolean): FakeElement[] {
    return [...(match(this) ? [this] : []), ...this.children.flatMap((child) => child.findAll(match))];
  }

  get text(): string {
    return [this.textContent, ...this.children.map((child) => child.text)].filter(Boolean).join(' ');
  }
}

export const installFakeDocument = (): void => {
  const body = new FakeElement('body');
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  Object.assign(globalThis, {
    CSS: { escape: (value: string) => value },
    // No element of this DOM scrolls, unless a test says so.
    getComputedStyle: () => ({ overflowY: 'visible' }),
    document: {
      body,
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, (listeners.get(type) ?? new Set()).add(listener)),
      removeEventListener: (type: string, listener: (event: unknown) => void) => listeners.get(type)?.delete(listener),
      /** A key pressed with the focus on the body reaches the document only. */
      emit: (type: string, event: unknown) => { for (const listener of [...listeners.get(type) ?? []]) listener(event); },
      listening: (type: string) => listeners.get(type)?.size ?? 0,
      createElement: (tag: string) => new FakeElement(tag),
      createElementNS: (_namespace: string, tag: string) => new FakeElement(tag),
      activeElement: null,
      head: new FakeElement('head'),
    },
  });
};
