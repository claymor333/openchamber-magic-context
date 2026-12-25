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

/** Replaces the content and returns the focus to the same control when it was inside. */
export const replaceKeepingFocus = (container: HTMLElement, ...children: HTMLElement[]): void => {
  const focusKey = (document.activeElement as HTMLElement | null)?.getAttribute?.('data-focus');
  container.replaceChildren(...children);
  if (focusKey) container.querySelector?.<HTMLElement>(`[data-focus="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
};

export const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{([a-zA-Z]+)\}/g, (match, key: string) => key in values ? String(values[key]) : match);

/** Counts whole units, like the dashboard: 60 hours are 2 days. */
export const relativeTime = (value: string | null, locale: string, now = Date.now()): string => {
  if (!value) return '—';
  const seconds = (Date.parse(value) - now) / 1_000;
  if (!Number.isFinite(seconds)) return '—';
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' });
  for (const [unit, size] of [['day', 86_400], ['hour', 3_600], ['minute', 60]] as const) {
    if (Math.abs(seconds) >= size) return format.format(Math.trunc(seconds / size), unit);
  }
  return format.format(Math.trunc(seconds), 'second');
};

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
