// The line icons of the Magic Context dashboard v0.21.7 (components/shared/Icon.tsx, MIT License,
// Copyright (c) 2025 Ufuk Altinok, see THIRD_PARTY_NOTICES.md): a 24×24 grid with a round stroke
// in the text colour, so that they follow the theme and the state of their control.
type Shape = [tag: 'path' | 'circle' | 'ellipse', attributes: Record<string, string>];

const path = (d: string): Shape => ['path', { d }];

const SHAPES = {
  folder: [path('M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2.2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z')],
  layers: [path('m12 3.5 8.5 4.5-8.5 4.5L3.5 8z'), path('m3.5 12 8.5 4.5 8.5-4.5'), path('m3.5 16 8.5 4.5 8.5-4.5')],
  gauge: [path('M4 19.5V11'), path('M9.33 19.5V5'), path('M14.67 19.5v-6'), path('M20 19.5V8.5')],
  user: [['circle', { cx: '12', cy: '8.5', r: '3.75' }], path('M4.75 20a7.25 7.25 0 0 1 14.5 0')],
  sliders: [
    path('M4 7h9'), path('M17 7h3'), ['circle', { cx: '15', cy: '7', r: '2' }],
    path('M4 17h3'), path('M11 17h9'), ['circle', { cx: '9', cy: '17', r: '2' }],
  ],
  list: [path('M9 6.5h11'), path('M9 12h11'), path('M9 17.5h11'), path('M4.5 6.5h.01'), path('M4.5 12h.01'), path('M4.5 17.5h.01')],
  database: [
    ['ellipse', { cx: '12', cy: '6', rx: '7', ry: '2.75' }],
    path('M5 6v12c0 1.52 3.13 2.75 7 2.75s7-1.23 7-2.75V6'), path('M5 12c0 1.52 3.13 2.75 7 2.75s7-1.23 7-2.75'),
  ],
} satisfies Record<string, Shape[]>;

export type IconName = keyof typeof SHAPES;

const SVG = 'http://www.w3.org/2000/svg';

export const icon = (name: IconName, size = 16): HTMLElement => {
  const svg = document.createElementNS(SVG, 'svg');
  for (const [key, value] of Object.entries({
    width: String(size), height: String(size), viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.75', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  })) svg.setAttribute(key, value);
  for (const [tag, attributes] of SHAPES[name]) {
    const shape = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, value);
    svg.append(shape);
  }
  return svg as unknown as HTMLElement;
};
