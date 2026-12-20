/**
 * The colours a metric's figures are drawn in: each figure's mark, its line,
 * and its chart, so a figure is the same colour wherever it is and a row of
 * them can be told apart without reading.
 *
 * Eight hues, one lightness each per theme, so no one of them shouts over the
 * rest. Checked against the dark and the light surfaces for contrast, and for
 * the colour-blind against the figures they sit beside — the order figures are
 * listed in keeps the nearest pairs apart. Never the only way to tell: every
 * figure carries its name and its own mark.
 *
 * Kept apart from the pickable colours, which are tuned to be seen as a dot on
 * either theme; these are a line on one, and each theme gets its own step.
 */
export const FIGURE_HUES = [
  'orange',
  'green',
  'violet',
  'yellow',
  'blue',
  'red',
  'teal',
  'amber',
] as const;

export type FigureHue = (typeof FIGURE_HUES)[number];

export const figureHueColors: Readonly<Record<FigureHue, { dark: string; light: string }>> = {
  orange: { dark: '#e07e2f', light: '#bf5914' },
  green: { dark: '#42b56b', light: '#028758' },
  violet: { dark: '#a386ee', light: '#7c5ec2' },
  yellow: { dark: '#c19600', light: '#a68003' },
  blue: { dark: '#37a3f1', light: '#037ac0' },
  red: { dark: '#e97074', light: '#bc484f' },
  teal: { dark: '#0db3a5', light: '#009390' },
  amber: { dark: '#d38a00', light: '#9f6700' },
};
