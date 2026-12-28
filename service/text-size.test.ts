// The text sizes of OpenChamber's Work Status rows, worked out from the one size that the host gives the frame.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { followTextSize, textSizes, type Device } from '../text-size.js';

const mouse = (screenWidth = 1920, screenHeight = 1080): Device => ({ touch: false, screenWidth, screenHeight });
const touch = (screenWidth: number, screenHeight: number, landscape = screenWidth > screenHeight): Device =>
  ({ touch: true, screenWidth, screenHeight, landscape });
const sizes = (row: number, small: number, icon: number) => ({ row, small, icon });
/** The width of the Work Status section, which the desktop card keeps at 300px or less. */
const section = (device: Device, sectionWidth: number): Device => ({ ...device, sectionWidth });

describe('text sizes from the host text size', () => {
  // The host sends its chat text size: 0.875 of its root size, or 1 of it where a touch screen is up to 1024px wide.
  const cases: Array<[string, string, Device, ReturnType<typeof sizes>]> = [
    ['a desktop', '14px', mouse(), sizes(13, 11, 13)],
    ['a desktop with a larger interface font', '21px', mouse(), sizes(19.5, 16.5, 19.5)],
    ['a small desktop screen', '14px', mouse(1000, 700), sizes(13, 11, 13)],
    ['a tablet with the desktop layout', '14px', touch(1280, 800), sizes(13, 11, 13)],
    ['a tablet with the desktop layout, up to 1024px wide', '16px', touch(800, 1280), sizes(13, 11, 13)],
    ['a tablet on its side that keeps its upright screen width', '14px', touch(820, 1180, true), sizes(13, 11, 13)],
    ['a phone', '16px', touch(390, 844), sizes(16, 16, 16)],
    ['a phone on its side', '16px', touch(844, 390), sizes(16, 16, 16)],
    ['a phone with the smallest interface font', '8px', touch(360, 780), sizes(8, 8, 8)],
    ['the desktop card on a small touch screen', '16px', section(touch(1000, 700), 276), sizes(13, 11, 13)],
    ['a narrow phone', '16px', section(touch(320, 700), 282), sizes(16, 16, 16)],
    ['the status pane of the mobile app on an upright tablet', '16px', section(touch(800, 1280), 762), sizes(16, 16, 16)],
    ['the status pane of the mobile app on a wide tablet', '14px', section(touch(1280, 800), 1242), sizes(13.5, 12.5, 16)],
    ['a mouse, whatever the width of the section', '14px', section(mouse(), 600), sizes(13, 11, 13)],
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

  test('reads the layout again when the screen turns, with the size that it read before', () => {
    const properties: Record<string, string> = {};
    const root = { style: { setProperty: (name: string, value: string) => { properties[name] = value; }, removeProperty: (name: string) => { delete properties[name]; } } };
    let device = section(touch(800, 1280), 762);
    const apply = followTextSize(() => device);
    apply('16px', root);
    assert.equal(properties['--mc-row'], '16px');
    // Wider than 1024px, the rows of the pane have their own size again. The host still sends 16px.
    device = section(touch(1280, 800), 1242);
    apply('16px', root);
    assert.equal(properties['--mc-row'], '13.5px');
  });
});
