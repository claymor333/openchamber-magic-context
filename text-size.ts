/**
 * Makes our text as large as the text of OpenChamber's own Work Status rows.
 *
 * The host gives a frame one size: its chat text size. The rows have other sizes, and no message says which
 * layout they are in, so this works them out as the host does, from the screen. The rules are those of
 * OpenChamber 2.11.1 and 2.12.0: `styles/mobile.css`, `lib/runtimeSurface.ts` and `WorkStatusPrimitives.tsx`.
 */
export type Device = { touch: boolean; screenWidth: number; screenHeight: number; landscape?: boolean };
export type TextSizes = { row: number; small: number; icon: number };

/** The chat text is 1 of the root size on a touch screen up to 1024px wide, and 0.875 of it elsewhere. */
const largeChatText = (device: Device): boolean => {
  // Some browsers keep the upright screen width when the screen turns.
  const width = device.landscape ? Math.max(device.screenWidth, device.screenHeight) : device.screenWidth;
  return device.touch && width <= 1_024;
};

/**
 * The phone layout has larger rows; a touch screen with the desktop layout does not. Its rows use the typography
 * classes, and on a touch screen up to 1024px `mobile.css` unsets their size, so they inherit the root size.
 */
const phoneLayout = (device: Device): boolean =>
  device.touch && (device.screenWidth <= 768 || Math.min(device.screenWidth, device.screenHeight) < 600);

/** Null for a host that gives no size. */
export const textSizes = (fontSize: string | undefined, device: Device, large = largeChatText(device)): TextSizes | null => {
  const host = Number.parseFloat(fontSize ?? '');
  if (!(host > 0)) return null;
  const root = large ? host : host / 0.875;
  const phone = phoneLayout(device);
  const size = (rem: number) => Math.round(root * rem * 100) / 100;
  // In rem of the host: a row, a note under a row, and the icon of a row.
  return { row: size(phone ? 1 : 0.8125), small: size(phone ? 1 : 0.6875), icon: size(phone ? 1 : 0.8125) };
};

const readDevice = (): Device => {
  const { screen } = window;
  const media = (query: string) => Boolean(window.matchMedia?.(query).matches);
  return {
    touch: media('(pointer: coarse)') || media('(hover: none)') || (globalThis.navigator?.maxTouchPoints ?? 0) > 0,
    screenWidth: screen?.width ?? Number.POSITIVE_INFINITY,
    screenHeight: screen?.height ?? Number.POSITIVE_INFINITY,
    landscape: screen?.orientation?.type.startsWith('landscape'),
  };
};

type Styled = { style: { setProperty(name: string, value: string): void; removeProperty(name: string): unknown } };

/** Returns what sets the size variables of the styles for each context that the host sends. */
export const followTextSize = (device: () => Device = readDevice) => {
  // The host works its size out when the size setting changes, not when the screen turns. So a size keeps the
  // reading that it had when it first came.
  let read: { fontSize: string; large: boolean } | undefined;
  return (fontSize: string | undefined, root: Styled): void => {
    const now = device();
    if (fontSize !== undefined && read?.fontSize !== fontSize) read = { fontSize, large: largeChatText(now) };
    const sizes = textSizes(fontSize, now, read?.large);
    const values = sizes && {
      '--mc-row': `${sizes.row}px`,
      '--mc-small': `${sizes.small}px`,
      '--mc-icon': `${sizes.icon}px`,
      // The dots and the bar grow with the row. 13px is a row of the desktop layout at the normal size.
      '--mc-scale': `${Math.round(sizes.row / 13 * 1000) / 1000}`,
    };
    for (const name of ['--mc-row', '--mc-small', '--mc-icon', '--mc-scale'] as const) {
      if (values) root.style.setProperty(name, values[name]);
      else root.style.removeProperty(name);
    }
  };
};
