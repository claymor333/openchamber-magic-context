// The rule of all cards for hover sets the four border colours. A card with a blue stripe needs a
// stronger rule, or the stripe goes away under the pointer.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sessionStyles } from '../dashboard/styles-sessions.js';
import { sharedStyles } from '../dashboard/styles-shared.js';

describe('dashboard card stripe', () => {
  test('stays blue while the pointer is on the card', () => {
    assert.match(sharedStyles, /:is\(\.mcs, \.mcp\) \.card:hover \{ border-color:/);
    for (const card of ['mcp-smart', 'mcp-group']) {
      assert.match(sessionStyles, new RegExp(`\\.mcp \\.card\\.${card}:hover[^{}]*\\{[^}]*border-left-color: var\\(--accent\\)`), card);
    }
  });
});
