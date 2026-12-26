// The model settings of Magic Context as the two editing forms take them. The service checks each
// value again with the same rules.
import { button } from './dom.js';
import type { Page } from './view.js';

export const HARNESSES = [['opencode', 'OpenCode'], ['pi', 'Pi'], ['omp', 'OMP']] as const;
export type Harness = typeof HARNESSES[number][0];

/** The name of the setting beside a model, and its values where Magic Context fixes them. */
export const qualifierOf = (harness: Harness): string => harness === 'opencode' ? 'variant' : 'thinking_level';
export const thinkingLevels = (harness: Harness): string[] =>
  ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', ...harness === 'omp' ? ['inherit', 'auto'] : []];

/** `provider/model`, with no address and no leading dash, which a command would read as an option. */
export const validModel = (value: string): boolean => value.length <= 200 && !/\s/.test(value) && !value.startsWith('-')
  && !value.includes('://') && /^[^/{}]+\/[^{}]*[^/{}]$/.test(value);
export const validVariant = (value: string): boolean => /^[A-Za-z0-9_.-]{1,64}$/.test(value);

/** A model as a file can hold it: the name, or an entry with its own settings. */
export const modelName = (value: unknown): string => typeof value === 'string' ? value
  : typeof value === 'object' && value !== null && 'model' in value && typeof value.model === 'string' ? value.model : '';

/**
 * OpenChamber's picker takes the focus out of the frame and does not give it back. This puts it on
 * the button that opened the picker, which a drawing may have made anew. Once more after a moment,
 * for a host that moves the focus after it answered. A control the user went to keeps it.
 */
const giveBack = (focusName: string): void => {
  const take = (): void => {
    const active = document.activeElement;
    if (document.hasFocus() && active && active !== document.body) return;
    document.body.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focusName)}"]`)?.focus({ preventScroll: true });
  };
  take();
  setTimeout(take, 150);
};

/**
 * The button that opens OpenChamber's own model picker, for an OpenCode model. Null where the host
 * has no picker; the user then types the name. `apply` runs only when the user chose a model.
 */
export const pickButton = (
  page: Page, label: string, focusName: string, current: () => string, apply: (model: string) => void, failed: () => void,
): HTMLElement | null => {
  const pick = page.picker?.();
  if (!pick) return null;
  return button('btn sm model-pick', label, focusName, () => {
    void pick(current()).then((model) => { if (model) apply(model); }, failed).finally(() => giveBack(focusName));
  });
};
