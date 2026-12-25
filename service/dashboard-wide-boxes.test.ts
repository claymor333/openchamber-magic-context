// The menu of a wide page takes 176 px of the window, so a width of the window does not say how much
// room a box has. What stays in view under a wide table must measure the box that scrolls the table.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { dreamerStyles } from '../dashboard/styles-dreamer.js';
import { projectStyles } from '../dashboard/styles-project.js';
import { sessionStyles } from '../dashboard/styles-sessions.js';

const rule = (styles: string, selector: string): string => new RegExp(`${selector.replace(/\./g, '\\.')} \\{([^}]*)\\}`).exec(styles)?.[1] ?? '';

describe('dashboard text under a wide table', () => {
  test('is measured by the box that scrolls the table', () => {
    assert.match(rule(projectStyles, '.mcp .mcp-scroll'), /container-type: inline-size/);
    for (const [styles, selector] of [[dreamerStyles, '.mcp .dreamer-detail'], [sessionStyles, '.mcp .historian-error-text']] as const) {
      assert.match(rule(styles, selector), /max-width: min\(\d+px, 100cqw\)/, selector);
      assert.doesNotMatch(rule(styles, selector), /\dvw/, selector);
    }
  });
});
