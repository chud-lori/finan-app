// @ts-check
import { clamp, mix } from './motion';

/** @typedef {import('./types').Rgb} Rgb */

/** @param {string} hex @returns {Rgb} */
const rgb = (hex) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

/** @param {Rgb} colour */
export const css = (colour) => `rgb(${colour.map(Math.round).join()})`;

/** @param {Rgb} from @param {Rgb} to @param {number} k @returns {Rgb} */
export const blend = (from, to, k) => from.map((v, i) => mix(v, to[i], clamp(k)));

// Teal is money that stayed, rose is money that went, wine is for the label.
export const COLOURS = {
  paper: rgb('#f9fafb'),
  teal: rgb('#0b7a70'),
  deep: rgb('#075e57'),
  sea: rgb('#3fa596'),
  mist: rgb('#94d3c6'),
  mint: rgb('#c9ebe2'),
  pale: rgb('#e3f5f0'),
  blush: rgb('#f8ebe9'),
  pink: rgb('#f4b3ad'),
  rose: rgb('#ea6a66'),
  ember: rgb('#a63b45'),
  wine: rgb('#3a1322'),
  ink: rgb('#0b2b2a'),
  white: [255, 255, 255],
};

/** @param {Rgb} colour */
const luminance = (colour) => {
  const [r, g, b] = colour.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** @param {Rgb} a @param {Rgb} b */
export const contrast = (a, b) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

/** @param {boolean} [warm] */
const darkInk = (warm) => warm ? COLOURS.wine : COLOURS.ink;

/** @param {Rgb} colour @param {boolean} [warm] @returns {Rgb} */
export const inkOn = (colour, warm) => {
  const white = contrast(colour, COLOURS.white);
  const dark = darkInk(warm);
  return white >= 4.5 || white > contrast(colour, dark) ? COLOURS.white : dark;
};

// Moves a colour until one of the two inks reads on it at 4.5:1.
/** @param {Rgb} colour @param {boolean} [warm] @returns {Rgb} */
export const readable = (colour, warm) => {
  const dark = darkInk(warm);
  const target = 4.6;
  if (contrast(colour, COLOURS.white) >= target || contrast(colour, dark) >= target) return colour;
  const darken = luminance(colour) < 0.22;
  const towards = darken ? [0, 0, 0] : COLOURS.white;
  const ink = darken ? COLOURS.white : dark;
  let result = colour;
  for (let i = 0; i < 60 && contrast(result, ink) < target; i++) result = blend(result, towards, 0.02);
  return result;
};

// One shade for each month of income, deep to pale.
/** @param {number} count @returns {Rgb[]} */
export const incomeShades = (count) => Array.from({ length: count }, (_, i) => {
  const k = count > 1 ? i / (count - 1) : 0;
  return readable(k < 0.5
    ? blend(COLOURS.deep, COLOURS.sea, (k / 0.5) ** 1.3)
    : blend(COLOURS.sea, COLOURS.pale, ((k - 0.5) / 0.5) ** 0.8));
});

export const CATEGORY_COLOURS = ['#ea6a66', '#ef8f88', '#f2a69f', '#f5bbb4', '#f7cfc9'].map(hex => readable(rgb(hex), true));

export const GROWTH = readable(rgb('#1f8e81'));
