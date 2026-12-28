// The text sizes of OpenChamber's Work Status rows, worked out from the one size that the host gives the frame.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { followTextSize, textSizes, type Device } from '../text-size.js';

const mouse = (screenWidth = 1920, screenHeight = 1080): Device => ({ touch: false, screenWidth, screenHeight });
const touch = (screenWidth: number, screenHeight: number, landscape = screenWidth > screenHeight): Device =>
  ({ touch: true, screenWidth, screenHeight, landscape });
const sizes = (row: number, small: number, icon: number) => ({ row, small, icon });

describe('text sizes from the host text size', () => {
  // The host sends its chat text size: 0.875 of its root size, or 1 of it where a touch screen is up to 1024px wide.
  const cases: Array<[string, string, Device, ReturnType<typeof sizes>]> = [
    ['a desktop', '14px', mouse(), sizes(13, 11, 13)],
    ['a desktop with a larger interface font', '21px', mouse(), sizes(19.5, 16.5, 19.5)],
    ['a small desktop screen', '14px', mouse(1000, 700), sizes(13, 11, 13)],
    ['a tablet with the desktop layout', '14px', touch(1280, 800), sizes(13, 11, 13)],
    ['a tablet with the desktop layout, up to 1024px wide', '16px', touch(800, 1280), sizes(13, 11, 13)],
    ['a tablet on its side that keeps its upright screen width', '14px', touch(820, 1180, true), sizes(13, 11, 13)],
    ['a phone', '16px', touch(390, 844), sizes(14, 14, 16)],
    ['a phone on its side', '16px', touch(844, 390), sizes(14, 14, 16)],
    ['a phone with the smallest interface font', '8px', touch(360, 780), sizes(7, 7, 8)],
  ];
  for (const [name, fontSize, device, expected] of cases) {
    test(`matches the built-in rows of ${name}`, () => { assert.deepEqual(textSizes(fontSize, device), expected); });
  }

  test('keeps the present sizes for a host that gives no size', () => {
    assert.equal(textSizes(undefined, mouse()), null);
    assert.equal(textSizes('large', mouse()), null);
  });

  test('keeps its reading of a size when the screen turns, and reads a new size again', () => {
    const properties: Record<string, string> = {};
    const root = { style: { setProperty: (name: string, value: string) => { properties[name] = value; }, removeProperty: (name: string) => { delete properties[name]; } } };
    let device = touch(800, 1280);
    const apply = followTextSize(() => device);
    apply('16px', root);
    assert.equal(properties['--mc-row'], '13px');
    // The host does not work its size out again when the screen turns.
    device = touch(1280, 800);
    apply('16px', root);
    assert.equal(properties['--mc-row'], '13px');
    apply('14px', root);
    assert.deepEqual(properties, { '--mc-row': '13px', '--mc-small': '11px', '--mc-icon': '13px', '--mc-scale': '1' });
    apply(undefined, root);
    assert.deepEqual(properties, {});
  });
});
