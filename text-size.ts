/**
 * Makes our text as large as the text of OpenChamber's own Work Status rows.
 *
 * The host gives a frame one size: its chat text size. The rows have other sizes, and no message says which
 * layout they are in, so this works them out as the host does. The rules are those of OpenChamber 2.11.1 and
 * 2.12.0: `styles/mobile.css`, `lib/runtimeSurface.ts`, `WorkStatusPrimitives.tsx` and `MobileStatusPane.tsx`.
 */
export type Device = {
  touch: boolean;
  screenWidth: number;
  screenHeight: number;
  landscape?: boolean;
  /** The width of the Work Status section. The panel has none. */
  sectionWidth?: number;
};
export type TextSizes = { row: number; small: number; icon: number };

/** `mobile.css` changes sizes on a touch screen up to this width: the chat text is then the whole root size. */
const upTo1024 = (device: Device): boolean => {
  // Some browsers keep the upright screen width when the screen turns.
  const width = device.landscape ? Math.max(device.screenWidth, device.screenHeight) : device.screenWidth;
  return device.touch && width <= 1_024;
};

/**
 * The touch layout of Work Status has larger rows: the status pane of a phone, and of the mobile app on a tablet.
 * The desktop card is 300px wide, also on a touch screen, and the pane is as wide as the screen. A narrow phone is
 * known by its screen.
 */
const touchRows = (device: Device): boolean => device.touch && ((device.sectionWidth ?? 0) > 300
  || device.screenWidth <= 768 || Math.min(device.screenWidth, device.screenHeight) < 600);

/** Null for a host that gives no size. `largeRead` says how the host read its root size when it made `fontSize`. */
export const textSizes = (fontSize: string | undefined, device: Device, largeRead = upTo1024(device)): TextSizes | null => {
  const host = Number.parseFloat(fontSize ?? '');
  if (!(host > 0)) return null;
  const root = largeRead ? host : host / 0.875;
  const size = (rem: number) => Math.round(root * rem * 100) / 100;
  // In rem of the host: a row, a note under a row, and the icon of a row.
  if (!touchRows(device)) return { row: size(0.8125), small: size(0.6875), icon: size(0.8125) };
  // The touch rows use the typography classes. Up to 1024px `mobile.css` unsets their size, so they take the root size.
  const large = upTo1024(device);
  return { row: size(large ? 1 : 0.84375), small: size(large ? 1 : 0.78125), icon: size(1) };
};

export const readDevice = (): Device => {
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

/** Returns what sets the size variables of the styles, for each context that the host sends and each new layout. */
export const followTextSize = (device: () => Device = readDevice) => {
  // The host works its size out when the size setting changes, not when the screen turns. So a size keeps the
  // reading of the root size that it had when it first came.
  let read: { fontSize: string; large: boolean } | undefined;
  return (fontSize: string | undefined, root: Styled): void => {
    const now = device();
    if (fontSize !== undefined && read?.fontSize !== fontSize) read = { fontSize, large: upTo1024(now) };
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
