// @ts-check
import { COLOURS } from '../colour';
import { block } from '../geometry';
import { labelScale, monthScale } from '../layout';
import { clamp, mix, smooth, spring } from '../motion';
import { FAR, hills, labelPlace } from './shared';

/** @typedef {import('../types').Story} Story */

/** @param {Story} story */
const labelOf = story => /** @type {import('../types').StoryLabel} */ (story.label);

/** @param {Story} story */
export const highestOf = story => Math.max(story.highest, ...story.months.map(m => m.income));

/** @type {import('../types').Chapter} */
export const label = {
  id: 'label',
  title: 'Your year in two words',
  bars: ['R', 'V', 'dbpkso', 'dbpks', 'dbp'],
  cut: 1800,
  continues: ['standout'],
  cover: 'rose',
  when: story => story.label !== null,
  from: ({ width, height }) => [width * 0.3, height],
  say: story => [`You’re ${/^[AEIOU]/.test(labelOf(story).name[0]) ? 'an' : 'a'} ${labelOf(story).name.join(' ')}.`, ...labelOf(story).facts],

  draw: ({ story, layout, type, t, previous }) => {
    const { wide, width, height, margin, top, head, body, bottom } = layout;
    const { name, facts } = labelOf(story);
    const count = story.months.length;
    const continued = previous === 'standout';
    const final = labelScale(layout, highestOf(story));
    const scale = continued
      ? mix(monthScale(layout, story.highest), final, spring(t - 0.05, 0.55, 0.82))
      : final * spring(t - 0.5, 0.5, 0.78);
    const fall = continued ? spring(t - 0.35, 0.42, 0.9) : 1;
    const ceiling = (height / Math.max(scale, 1e-9)) * 1.05;
    const shapes = hills(story, (u, value) => [(u / count) * width, height - value * scale], block(0, 0, width, height), {
      income: value => mix(ceiling, value, fall),
    });

    const place = labelPlace(layout, type, name);
    const article = /^[AEIOU]/.test(name[0]) ? 'You’re an' : 'You’re a';
    /** @type {import('../types').Mark[]} */
    const marks = [...type.words(article, margin, place.y - place.size * 0.88, head, FAR, t - 1.5)];
    name.forEach((word, i) => {
      const since = t - 2 - i * 0.12;
      const k = spring(since, 0.62, 0.72);
      marks.push({
        role: 'label',
        text: word,
        x: place.x - (1 - k) * place.size * 0.5,
        y: place.y + i * place.leading,
        size: place.size,
        weight: Math.round(mix(560, 300, clamp(k)) / 10) * 10,
        face: 'display',
        alpha: smooth(since / 0.25),
      });
    });

    let y = wide ? top : place.y + place.leading + body * 2.5;
    facts.forEach((fact, i) => {
      const lines = type.body(fact, wide ? width * 0.62 : margin, y, body, wide ? width * 0.38 - margin : width - margin * 2, t - 4 - i * 0.6);
      marks.push(...lines);
      y = lines.end + body * 1.75;
    });

    if (story.amounts) {
      // The totals stand at the right, over the last months, where there is room for them.
      const lastMonths = story.months.slice(-Math.ceil(count / 2));
      const highestSpent = Math.max(...lastMonths.map(m => m.expense)) * final;
      const lowestSpent = Math.min(...lastMonths.map(m => m.expense)) * final;
      const lowestIncome = Math.min(...lastMonths.map(m => m.income)) * final;
      const gap = lowestIncome - highestSpent;
      if (story.kept > 0 && gap > body * 1.5) {
        marks.push(...type.body(`${story.money(story.kept)} stayed`, width - margin, height - highestSpent - gap / 2 + body * 0.34, body, FAR, t - 3, { right: true }));
      }
      const line = Math.max(lowestSpent * 0.42, height - bottom + 10);
      if (Math.min(lowestSpent, lowestIncome) > line + body) {
        marks.push(...type.body(`${story.money(story.expense)} went out`, width - margin, height - line, body, FAR, t - 3.2, { right: true }));
      }
    }
    return { shapes, marks };
  },
};
