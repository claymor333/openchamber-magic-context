// The harness badge of the dashboard's HarnessBadge.tsx. The extension reads the two OpenCode stores.
import { node } from './dom.js';

const HARNESS: Record<string, { short: string; title: string }> = {
  opencode: { short: 'OC', title: 'OpenCode' },
  opencode2: { short: 'OC2', title: 'OpenCode 2' },
};

export const harnessBadge = (harness: string): HTMLElement => {
  const element = node('span', 'pill amber harness', HARNESS[harness]?.short ?? harness);
  element.setAttribute('title', HARNESS[harness]?.title ?? harness);
  return element;
};
