// The picker of the dashboard (components/shared/FilterSelect.tsx, MIT License, see
// THIRD_PARTY_NOTICES.md), with Escape. view-cache.ts has its own, older copy of it.
import { append, button, node } from './dom.js';

export type FilterSelect = {
  label: string;
  focusKey: string;
  options: ReadonlyArray<readonly [value: string, text: string]>;
  value: string;
  /** Which edge of the trigger the list starts at. */
  align?: 'left' | 'right';
  onChange: (value: string) => void;
};

export const filterSelect = ({ label, focusKey, options, value, align = 'right', onChange }: FilterSelect): HTMLElement => {
  const root = node('div', align === 'left' ? 'fsel left' : 'fsel');
  const list = node('div', 'fsel-dropdown');
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', label);
  list.hidden = true;
  const outside = (event: Event): void => {
    if (!root.contains(event.target as Node)) show(false);
  };
  const show = (open: boolean): void => {
    list.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) document.addEventListener?.('mousedown', outside);
    else document.removeEventListener?.('mousedown', outside);
  };
  const trigger = button('fsel-trigger', '', focusKey, () => show(list.hidden));
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-label', label);
  append(trigger,
    node('span', 'fsel-value', options.find(([optionValue]) => optionValue === value)?.[1] ?? value),
    node('span', 'fsel-chevron', '▾'));
  append(list, ...options.map(([optionValue, text]) => {
    const item = button(optionValue === value ? 'fsel-option active' : 'fsel-option', text, `${focusKey}-${optionValue}`, () => {
      show(false);
      // The redraw that a change causes keeps the focus on the trigger.
      trigger.focus();
      onChange(optionValue);
    });
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(optionValue === value));
    return item;
  }));
  root.addEventListener('keydown', (event) => {
    const key = event as KeyboardEvent;
    if (key.key !== 'Escape' || list.hidden) return;
    key.preventDefault();
    show(false);
    trigger.focus();
  });
  return append(root, trigger, list);
};
