// All text goes in as text. Stored directives and log lines can contain markup.
export const node = (tag: keyof HTMLElementTagNameMap, className = '', text = ''): HTMLElement => {
  const element = document.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  return element;
};

export const append = (parent: HTMLElement, ...children: Array<HTMLElement | null | false>): HTMLElement => {
  parent.append(...children.filter((child): child is HTMLElement => Boolean(child)));
  return parent;
};

/** A button that stays in place keeps the focus, so each one has a stable focus key. */
export const button = (className: string, text: string, focusKey: string, onClick: () => void): HTMLElement => {
  const element = node('button', className, text);
  element.setAttribute('type', 'button');
  element.setAttribute('data-focus', focusKey);
  element.addEventListener('click', onClick);
  return element;
};

/**
 * Replaces the content and returns the focus to the same control when it was inside. A field also
 * keeps its selection and its scroll position, which a new element does not have.
 */
export const keepingFocus = (): ((container: HTMLElement, ...children: HTMLElement[]) => void) => {
  const held = document.activeElement as HTMLTextAreaElement | null;
  const focusKey = held?.getAttribute?.('data-focus');
  // Read before the redraw. A control that is not a text field has no selection.
  const { selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft } = held ?? {} as Partial<HTMLTextAreaElement>;
  return (container, ...children) => {
    // Children that stay as they are do not leave the page, so that one that scrolls keeps its position.
    if (children.length !== container.children?.length || children.some((child, at) => container.children[at] !== child)) {
      container.replaceChildren(...children);
    }
    const next = focusKey ? container.querySelector?.<HTMLTextAreaElement>(`[data-focus="${CSS.escape(focusKey)}"]`) : null;
    if (!next) return;
    next.focus({ preventScroll: true });
    if (typeof selectionStart !== 'number' || typeof next.selectionStart !== 'number') return;
    next.setSelectionRange(selectionStart, selectionEnd!, selectionDirection!);
    // After the selection, which may scroll to the caret.
    next.scrollTop = scrollTop!;
    next.scrollLeft = scrollLeft!;
  };
};

/** For children that are all new. A view that moves a field it kept calls `keepingFocus` before. */
export const replaceKeepingFocus = (container: HTMLElement, ...children: HTMLElement[]): void => keepingFocus()(container, ...children);

/**
 * A redraw can make an element that scrolls anew, at its start. Call this before the redraw and the
 * result after it: each element of the class gets the position of the one in its place before.
 */
export const keepingScroll = (container: HTMLElement, className: string): (() => void) => {
  const found = (): HTMLElement[] => Array.from(container.querySelectorAll?.<HTMLElement>(`.${className}`) ?? []);
  const held = found().map(({ scrollLeft, scrollTop }) => ({ scrollLeft, scrollTop }));
  return () => found().forEach((element, at) => {
    const place = held[at];
    if (place?.scrollLeft) element.scrollLeft = place.scrollLeft;
    if (place?.scrollTop) element.scrollTop = place.scrollTop;
  });
};

export const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{([a-zA-Z]+)\}/g, (match, key: string) => key in values ? String(values[key]) : match);

export const clockTime = (value: string | number | Date | null, locale: string): string => {
  if (value === null) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(date);
};

export const byteSize = (bytes: number | null, locale: string): string => {
  if (bytes === null) return '—';
  const [unit, size] = bytes >= 1_048_576 ? ['megabyte', 1_048_576] as const : ['kilobyte', 1_024] as const;
  return new Intl.NumberFormat(locale, { style: 'unit', unit, maximumFractionDigits: 0 }).format(bytes / size);
};

const styled = new Set<string>();

/** Adds a view's style sheet to the page, once. */
export const useStyles = (css = ''): void => {
  if (!css || styled.has(css)) return;
  styled.add(css);
  document.head.append(node('style', '', css));
};
