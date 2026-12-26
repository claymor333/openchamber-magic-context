// Keeps the setting that the user reads at its place while its page is drawn again.

/** A setting's row, or the row of a Dreamer task in the table that takes the place of its rows. */
const ROWS = '.config-field, [data-focus^="config-task:"]';

const nameOf = (row: HTMLElement): string => {
  const focus = row.getAttribute('data-focus');
  const key = focus?.startsWith('config-task:') ? `dreamer.tasks.${focus.slice('config-task:'.length)}.`
    : row.querySelector('.config-field-key')?.textContent ?? '';
  // The field for a setting's value for all models is the row of the setting itself.
  return /^dreamer\.tasks\.[^.]+\./.exec(key)?.[0] ?? key.replace(/\.default$/, '');
};

/**
 * The controls, a notice or a line above make the page longer or shorter. Where the user scrolled
 * down, the first setting on screen that is still there afterwards stays where it was.
 */
export const keepReading = (content: HTMLElement, draw: () => void): void => {
  // The view scrolls by itself on a wide page, and with the document on a narrow one. Its style
  // allows both at any width, so what is scrolled says which it is.
  const inside = content.scrollTop > 0;
  const scroller = inside ? content : document.scrollingElement;
  if (!scroller?.scrollTop) return draw();
  const rows = () => Array.from(content.querySelectorAll<HTMLElement>(ROWS)).filter((row) => row.getClientRects().length);
  const edge = inside ? content.getBoundingClientRect().top : 0;
  const seen = rows().map((row) => ({ name: nameOf(row), box: row.getBoundingClientRect() })).filter(({ box }) => box.bottom > edge);
  draw();
  const now = new Map(rows().map((row) => [nameOf(row), row]));
  const same = seen.find(({ name }) => now.has(name));
  if (same) scroller.scrollTop += now.get(same.name)!.getBoundingClientRect().top - same.box.top;
};
