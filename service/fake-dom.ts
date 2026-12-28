// The few DOM members that the dashboard views use, for tests. It has no HTML parsing at all.
export class FakeElement {
  readonly tagName: string;
  className = '';
  textContent = '';
  value = '';
  hidden = false;
  readOnly = false;
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  attributes = new Map<string, string>();
  listeners = new Map<string, Array<(event: unknown) => void>>();
  /** The listeners that were added for the capture phase. */
  capturing = new Set<(event: unknown) => void>();
  style = Object.defineProperties({}, {
    setProperty: { writable: true, value(this: Record<string, string>, name: string, value: string) { this[name] = value; } },
    removeProperty: { writable: true, value(this: Record<string, string>, name: string) { delete this[name]; } },
  }) as Record<string, string> & { setProperty?: (name: string, value: string) => void; removeProperty?: (name: string) => void };

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  /** As in a browser: an element that moves leaves its old place, and loses the focus on the way. */
  append(...children: FakeElement[]): void {
    for (const child of children) {
      child.remove();
      child.parent = this;
      this.children.push(child);
    }
  }

  insertBefore(child: FakeElement, before: FakeElement | null): void {
    child.remove();
    child.parent = this;
    this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, child);
  }

  prepend(...children: FakeElement[]): void {
    const rest = [...this.children];
    this.replaceChildren(...children, ...rest);
  }

  replaceChildren(...children: FakeElement[]): void {
    for (const child of [...this.children]) child.remove();
    this.append(...children);
  }

  remove(): void {
    if (!this.parent) return;
    const document = (globalThis as unknown as { document?: { activeElement: unknown; body: unknown } }).document;
    if (document?.activeElement && this.contains(document.activeElement)) document.activeElement = document.body;
    this.parent.children = this.parent.children.filter((child) => child !== this);
    this.parent = null;
    // As in a browser: an element that leaves the page is at its start when it comes back.
    for (const element of [this, ...this.findAll(() => true)] as Array<{ scrollTop?: number; scrollLeft?: number }>) {
      if (element.scrollTop) element.scrollTop = 0;
      if (element.scrollLeft) element.scrollLeft = 0;
    }
  }

  get lastElementChild(): FakeElement | null {
    return this.children.at(-1) ?? null;
  }

  replaceWith(next: FakeElement): void {
    this.parent?.insertBefore(next, this);
    this.remove();
  }

  isEqualNode(other: FakeElement): boolean {
    const own = (element: FakeElement) => JSON.stringify([element.tagName, element.className, element.textContent, [...element.attributes].sort(), element.style]);
    return own(this) === own(other) && this.children.length === other.children.length
      && this.children.every((child, index) => child.isEqualNode(other.children[index]!));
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

  /** The document keeps what was scrolled into view, so that a test can tell. */
  scrollIntoView(options?: unknown): void {
    (globalThis as unknown as { document: { scrolled: Array<{ element: FakeElement; options: unknown }> } }).document.scrolled.push({ element: this, options });
  }

  /** As in a browser: an element that is hidden, or inside a hidden one, does not take the focus. */
  focus(): void {
    for (let element: FakeElement | null = this; element; element = element.parent) if (element.hidden) return;
    Object.assign((globalThis as unknown as { document: object }).document, { activeElement: this });
  }

  contains(element: unknown): boolean {
    return this.findAll((candidate) => candidate === element).length > 0;
  }

  /** Only a selector of one class, or of one attribute without a value. */
  querySelectorAll(selector = ''): FakeElement[] {
    const [, className] = /^\.([A-Za-z0-9_-]+)$/.exec(selector) ?? [];
    if (className !== undefined) return this.findAll((element) => element.className.split(' ').includes(className));
    const [, name] = /^\[([a-z-]+)\]$/.exec(selector) ?? [];
    return name === undefined ? [] : this.findAll((element) => element.getAttribute(name) !== null);
  }

  /** Only a selector of one attribute with its value, which is how the page finds a control again. */
  querySelector(selector = ''): FakeElement | null {
    const [, name, value] = /^\[([a-z-]+)="(.*)"\]$/.exec(selector) ?? [];
    return name === undefined ? null : this.find((element) => element.getAttribute(name) === value) ?? null;
  }

  addEventListener(type: string, listener: (event: unknown) => void, capture?: unknown): void {
    this.listeners.set(type, [...this.listeners.get(type) ?? [], listener]);
    if (capture === true) this.capturing.add(listener);
  }

  /** `capture` picks the listeners of one phase; without it, all of them hear the event. */
  emit(type: string, event: unknown = { preventDefault: () => undefined }, capture?: boolean): void {
    for (const listener of this.listeners.get(type) ?? []) {
      if (capture === undefined || capture === this.capturing.has(listener)) listener(event);
    }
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
      scrolled: [],
      hasFocus: () => true,
      head: new FakeElement('head'),
    },
  });
};
