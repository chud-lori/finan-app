// @ts-check
import { COLOURS } from '../colour';
import { block } from '../geometry';
import { labelScale } from '../layout';
import { clamp, mix, smooth, spring } from '../motion';
import { plural } from '../wording';
import { highestOf } from './label';
import { FAR, hills, labelPlace } from './shared';

/** @typedef {import('../types').Story} Story @typedef {import('../types').Layout} Layout
 *  @typedef {{ x: number, y: number, width: number, height: number }} Box */

const DONE = 99;

/** @param {Story} story */
const caption = (story) => {
  if (story.label) return { name: story.label.name, facts: story.label.short };
  const { transactions, count, covers, year } = story;
  const recorded = `${count(transactions)} ${plural(transactions, 'transaction')} recorded`;
  return { name: ['My', String(year)], facts: covers ? [covers, recorded] : [recorded] };
};

// The months of the year bent into a ring, January at the top. No amounts and no categories.
/** @param {Story} story @param {Box} box @param {import('../types').Type} type
 *  @param {{ t?: number, screen?: Layout }} [options] `screen` is the label chapter it grows out of.
 *  @returns {import('../types').Scene} */
export const picture = (story, box, type, { t = DONE, screen } = {}) => {
  const unit = box.width / 300;
  const highest = highestOf(story);
  const count = story.months.length;
  const curl = screen ? spring(t - 0.05, 0.6, 0.78) : 1;
  const grow = screen ? 1 : spring(t - 0.2, 0.5, 0.75);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height * 0.655;
  const hole = box.width * 0.215;
  const ringScale = ((box.width * 0.2) / highest) * grow;
  const scale = mix(screen ? labelScale(screen, highest) : ringScale, ringScale, curl);
  const joined = clamp(curl, 1e-4, 1);
  const radius = mix(box.width, 2 * Math.PI * hole, curl) / (joined * 2 * Math.PI);
  const base = mix(box.y + box.height, cy - hole, curl);
  const turn = Math.PI * (screen ? smooth((t - 0.45) / 1.1) : 1);

  /** @type {(u: number, value: number) => import('../types').Point} */
  const at = (u, value) => {
    const angle = (u / count - 0.5) * joined * 2 * Math.PI;
    const distance = radius + value * scale;
    const x = Math.sin(angle) * distance;
    const y = radius - Math.cos(angle) * distance + base - cy;
    return [cx + x * Math.cos(turn) - y * Math.sin(turn), cy + x * Math.sin(turn) + y * Math.cos(turn)];
  };
  const ground = block(box.x - 1, box.y - 1, box.width + 2, box.height + 2);
  const shapes = hills(story, at, ground, { joined });

  const { name, facts } = caption(story);
  const left = box.x + 22 * unit;
  const size = type.fit(name.join(' '), 52 * unit, 300, 256 * unit);
  const baseline = box.y + 58 * unit;
  const place = screen && story.label ? labelPlace(screen, type, name) : null;
  /** @type {import('../types').Mark[]} */
  const marks = name.map((text, i) => {
    const x = left - 2 * unit + i * type.width(`${name[0]} `, size, 300);
    const settled = { text, x, y: baseline, size, weight: 300, face: /** @type {const} */ ('display'), alpha: smooth(t / 0.4) };
    if (!place) return settled;
    const across = spring(t, 0.7, 0.9);
    return {
      ...settled,
      x: Math.max(box.x + 8 * unit, mix(place.x, x, across)),
      y: mix(place.y + i * place.leading, baseline, spring(t - i * 0.3, 0.62, 0.9)),
      size: mix(place.size, size, across),
      alpha: 1,
    };
  });
  const since = t - 1.2;
  const year = String(story.year);
  const yearSize = 34 * unit;
  marks.push(...type.body(year, cx - type.width(year, yearSize, 450, 'text') / 2, cy + 11.9 * unit, yearSize, FAR, since));
  facts.forEach((fact, i) => {
    const wanted = 14.5 * unit;
    const text = type.cut(fact, wanted * 0.8, 450, 256 * unit, 'text');
    marks.push(...type.body(text, left, baseline + (25 + i * 20) * unit, type.fit(text, wanted, 450, 256 * unit, 'text'), FAR, since - 0.15 - i * 0.1));
  });
  return { shapes, marks };
};
