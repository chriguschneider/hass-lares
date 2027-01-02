// The hazelnut of the card: the purse, the number beside the slider and the
// handle of the slider itself. Its three colours are fixed on purpose, in
// light and dark alike, so it stays a nut; they are the only ones of the
// page that do not come from the theme (tests/page.test.js).

const SVG = 'http://www.w3.org/2000/svg';

const LINE = '#8a5200';
const SHELL = '#ff9800';
const CUP = '#f3dcb4';

const VIEW_BOX = '-70 -78 140 148';
const STROKE_WIDTH = '7';

const PARTS = [
  {
    fill: SHELL,
    d: 'M0 -72C8 -58 24 -54 37 -44C60 -27 67 -2 62 9Q46 -2 31 11Q16 24 0 11Q-16 -2 -31 11Q-46 24 -62 9C-67 -2 -60 -27 -37 -44C-24 -54 -8 -58 0 -72Z',
  },
  {
    fill: CUP,
    d: 'M-61 23Q-46 38 -31 25Q-16 12 0 25Q16 38 31 25Q46 12 61 23C60 29 58 33 55 38C45 57 22 64 0 64C-22 64 -45 57 -55 38C-58 33 -60 29 -61 23Z',
  },
];

/**
 * The nut as an svg of the class `cls`, hidden from screen readers: whoever
 * shows it says what it means. `off` is the outline nut, drawn in the colour
 * of the secondary text by style.js (class `off`).
 */
export function nut(cls, off = false) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', off ? `${cls} off` : cls);
  svg.setAttribute('viewBox', VIEW_BOX);
  svg.setAttribute('aria-hidden', 'true');
  for (const part of PARTS) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', part.d);
    path.setAttribute('fill', part.fill);
    path.setAttribute('stroke', LINE);
    path.setAttribute('stroke-width', STROKE_WIDTH);
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
  }
  return svg;
}

const markup =
  `<svg xmlns="${SVG}" viewBox="${VIEW_BOX}">` +
  PARTS.map(
    (part) =>
      `<path d="${part.d}" fill="${part.fill}" stroke="${LINE}" stroke-width="${STROKE_WIDTH}" stroke-linejoin="round"/>`,
  ).join('') +
  '</svg>';

/** The nut as the handle of the slider: a CSS value for `background`. */
export const NUT_THUMB = `url("data:image/svg+xml,${encodeURIComponent(markup)}")`;
