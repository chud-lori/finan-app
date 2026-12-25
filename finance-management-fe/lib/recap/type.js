// @ts-check
import { css } from './colour';
import { clamp, smooth, spring } from './motion';

/** @typedef {import('./types').Ctx} Ctx @typedef {import('./types').Face} Face
 *  @typedef {import('./types').TextMark} TextMark */

export const FAMILIES = { display: 'Recap Display', text: 'Recap Text' };

/** A script the two fonts do not cover is set in the font of the system. */
export const FONTS = {
  display: `"${FAMILIES.display}", system-ui, sans-serif`,
  text: `"${FAMILIES.text}", system-ui, sans-serif`,
};

// These scripts change shape or direction when their letters are set one by one.
const JOINED_SCRIPT = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Thai}\p{Script=Lao}\p{Script=Tibetan}\p{Script=Myanmar}\p{Script=Khmer}\p{Script=Mongolian}]/u;

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** @param {string} text */
export const letters = (text) => Array.from(segmenter.segment(text), ({ segment }) => segment);

/** @param {number} size @param {Face} face */
const tracking = (size, face) => {
  if (face === 'text') return 0;
  if (size > 90) return -0.02 * size;
  return size > 44 ? -0.006 * size : 0.002 * size;
};

/** @param {Ctx} ctx @param {number} size @param {number} weight @param {Face} face */
const setFont = (ctx, size, weight, face) => {
  ctx.font = `${weight} ${size}px ${FONTS[face]}`;
  ctx.letterSpacing = `${tracking(size, face).toFixed(2)}px`;
};

/** @param {Ctx} ctx @returns {import('./types').Type} */
export const createType = (ctx) => {
  /** @type {import('./types').Type['width']} */
  const width = (text, size, weight, face = 'display') => {
    setFont(ctx, size, weight, face);
    return ctx.measureText(text).width;
  };

  /** @type {import('./types').Type['fit']} */
  const fit = (text, size, weight, room, face) =>
    Math.min(size, (size * Math.max(room, 1)) / Math.max(width(text, size, weight, face), 1));

  /** @type {import('./types').Type['cut']} */
  const cut = (text, size, weight, room, face) => {
    if (width(text, size, weight, face) <= room) return text;
    const kept = letters(text);
    while (kept.length > 1 && width(`${kept.join('').trimEnd()}…`, size, weight, face) > room) kept.pop();
    return `${kept.join('').trimEnd()}…`;
  };

  /** @type {import('./types').Type['wrap']} */
  const wrap = (text, size, weight, room, face) => {
    /** @type {string[]} */
    const lines = [];
    let line = '';
    for (const word of text.split(' ')) {
      const longer = line ? `${line} ${word}` : word;
      if (line && width(longer, size, weight, face) > room) {
        lines.push(line);
        line = word;
      } else {
        line = longer;
      }
    }
    return [...lines, line].map(l => cut(l, size, weight, room, face));
  };

  // Words settle into their line one after another. `end` is the last baseline.
  /** @type {import('./types').Type['words']} */
  const words = (text, x, y, size, room, t, options = {}) => {
    const { face = 'display', weight = 400, right = false, up = false, role } = options;
    const leading = size * (face === 'text' ? 1.36 : 1.12);
    const lines = wrap(text, size, weight, room, face);
    const first = up ? y - (lines.length - 1) * leading : y;
    /** @type {TextMark[]} */
    const marks = [];
    lines.forEach((line, row) => {
      let left = right ? x - width(line, size, weight, face) : x;
      for (const word of JOINED_SCRIPT.test(line) ? [line] : line.split(' ')) {
        const since = t - marks.length * 0.045;
        marks.push({
          text: word,
          x: left,
          y: first + row * leading + (1 - spring(since, 0.95, 0.8)) * size * 0.55,
          size, weight, face, role,
          alpha: smooth(since / 0.28),
        });
        left += width(`${word} `, size, weight, face);
      }
    });
    return Object.assign(marks, { end: first + (lines.length - 1) * leading });
  };

  return {
    width, fit, cut, wrap, words,
    body: (text, x, y, size, room, t, options) => words(text, x, y, size, room, t, { face: 'text', weight: 450, ...options }),
  };
};

/** @param {Ctx} ctx @param {TextMark} mark @param {import('./types').Arc} arc */
const drawAlongArc = (ctx, { text }, { x, y, radius, angle }) => {
  ctx.letterSpacing = '0px';
  ctx.textAlign = 'center';
  let travelled = 0;
  for (const piece of JOINED_SCRIPT.test(text) ? [text] : letters(text)) {
    const width = ctx.measureText(piece).width;
    const at = angle + (travelled + width / 2) / radius;
    ctx.save();
    ctx.translate(x + Math.cos(at) * radius, y + Math.sin(at) * radius);
    ctx.rotate(at + Math.PI / 2);
    ctx.fillText(piece, 0, 0);
    ctx.restore();
    travelled += width;
  }
};

/** @param {Ctx} ctx @param {import('./types').Mark} mark @param {import('./types').Rgb} ink */
export const drawMark = (ctx, mark, ink) => {
  const alpha = clamp(mark.alpha);
  if (alpha <= 0) return;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = css(ink);
  if ('draw' in mark) {
    ctx.strokeStyle = css(ink);
    mark.draw(ctx);
    return;
  }
  setFont(ctx, mark.size, mark.weight, mark.face);
  ctx.textAlign = mark.align ?? 'left';
  if (mark.arc) drawAlongArc(ctx, mark, mark.arc);
  else ctx.fillText(mark.text, mark.x, mark.y);
};
