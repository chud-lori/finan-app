// @ts-check
import { COLOURS } from '../colour';
import { block } from '../geometry';
import { monthScale } from '../layout';
import { clamp, mix, smooth, spring } from '../motion';
import { percentOf, plural } from '../wording';
import { FAR } from './shared';

/** @typedef {import('../types').Stage} Stage @typedef {import('../types').Story} Story
 *  @typedef {import('../types').StoryProject} Project @typedef {import('../types').TextMark} TextMark */

/** @param {Project} project @param {Story} story */
const entries = ({ count: number }, { count }) => number > 0 ? `${count(number)} ${plural(number, 'transaction')}` : null;

/** @param {Project} project */
const against = ({ spent, budget }) => budget && budget > 0
  ? { budget, left: Math.max(0, budget - spent), over: Math.max(0, spent - budget) }
  : { budget: null, left: 0, over: 0 };

/** @param {Story} story @param {number} amount @param {number|null} budget */
const sizeOf = (story, amount, budget) => story.amounts ? story.money(amount) : budget && percentOf(amount, budget);

/** @param {Story} story @param {Project} project @param {{ overShown?: boolean, brief?: boolean }} [options] */
const describe = (story, project, { overShown = false, brief = false } = {}) => {
  const { budget, over } = against(project);
  const count = brief ? null : entries(project, story);
  const tail = count ? `, in ${count}` : '';
  if (!budget) return story.amounts ? `spent${tail}` : count ?? '';
  if (!story.amounts) return `of its budget${tail}`;
  if (!over) return `of a ${story.money(budget)} budget${tail}`;
  return overShown ? `spent, with a ${story.money(budget)} budget${tail}` : `${story.money(over)} above the ${story.money(budget)} budget${tail}`;
};

/** @param {Story} story @param {Project} project */
const sayProject = (story, project) => {
  const { budget } = against(project);
  const size = sizeOf(story, project.spent, budget);
  const detail = [size, describe(story, project, { overShown: true })].filter(Boolean).join(' ');
  return detail ? `${project.name}: ${detail}.` : `${project.name}.`;
};

/** @typedef {{ share: number, colour: import('../types').Rgb, warm?: boolean, amount: number, name: string, value?: string, since: number }} Band */

// The bands below the first project: what is left of its budget or went past it, then the other projects.
/** @param {Stage} stage */
const bandsFor = ({ story, layout, t }) => {
  const [first, ...others] = story.projects;
  const { left, over, budget } = against(first);
  const thinnest = Math.max(34 / layout.height, 0.05);
  const everything = first.spent + left + others.reduce((sum, p) => sum + p.spent, 0);
  const shown = others.filter(p => p.spent / everything > Math.max(thinnest, 0.07)).slice(0, 2);
  const whole = first.spent + left + shown.reduce((sum, p) => sum + p.spent, 0);
  /** @type {Band[]} */
  const bands = [];
  if (left > 0) {
    bands.push({ share: left / whole, colour: COLOURS.teal, amount: left, name: `${sizeOf(story, left, budget)} left in the budget`, since: t - 1 });
  }
  if (over > 0) {
    bands.push({ share: over / whole, colour: COLOURS.ember, warm: true, amount: over, name: `${sizeOf(story, over, budget)} above the budget`, since: t - 1 });
  }
  const colours = [COLOURS.wine, COLOURS.pink];
  shown.forEach((project, i) => {
    bands.push({
      share: project.spent / whole, colour: colours[i], warm: true, amount: project.spent, name: project.name, since: t - 1.25 - i * 0.2,
      value: story.amounts ? story.money(project.spent) : entries(project, story) ?? undefined,
    });
  });
  return { bands, thinnest, spent: first.spent - over };
};

// The largest setting of the name in up to three lines.
/** @param {Stage} stage @param {string} name */
const setTitle = ({ layout, type }, name) => {
  const { wide, short, width, height, margin } = layout;
  const tallest = wide ? height * (short ? 0.27 : 0.34) : height * 0.17;
  const room = (width - margin * 2) * (wide ? 0.86 : 1);
  const smallest = wide ? 40 : 32;
  const words = name.split(' ');
  const options = [1, 2, 3].filter(lines => lines <= words.length).map((lines) => {
    /** @type {string[]} */
    const rows = [];
    let rest = words;
    for (let row = 0; row < lines; row++) {
      const target = rest.join(' ').length / (lines - row);
      let take = 1;
      while (take < rest.length - (lines - row - 1) && rest.slice(0, take + 1).join(' ').length <= target * 1.15) take++;
      rows.push(rest.slice(0, row === lines - 1 ? undefined : take).join(' '));
      rest = rest.slice(take);
    }
    const limit = wide ? tallest / (1 + (lines - 1) * 0.75) : Math.min(tallest, (height * 0.34) / lines);
    return { rows, size: Math.min(limit, ...rows.map(row => type.fit(row, 400, 300, room))) };
  });
  const best = options.reduce((a, b) => b.size > a.size * 1.08 ? b : a);
  if (best.size >= smallest) return best;
  const lines = type.wrap(name, smallest, 300, room);
  const rows = lines.length > 3 ? [...lines.slice(0, 2), type.cut(lines.slice(2).join(' '), smallest, 300, room)] : lines;
  return { rows, size: smallest };
};

/** @type {import('../types').Chapter} */
export const projects = {
  id: 'projects',
  title: 'Projects',
  bars: ['dbp', 'dbpk', 'dbpks', 'dbp'],
  cut: 1500,
  cover: 'pink',
  effects: [{ sound: 'stamp', at: 2 }],
  when: story => story.projects.length > 0,
  say: story => story.projects.map(project => sayProject(story, project)),
  from: (layout, story, previous) => {
    const { width, height } = layout;
    if (previous !== 'standout' || !story.standout) return [width * 0.2, height * 0.6];
    const x = ((story.standout.index + 0.5) / story.months.length) * width;
    return [x, height - story.highest * monthScale(layout, story.highest) * 0.8];
  },

  draw: (stage) => {
    const { story, layout, type, t, moment } = stage;
    const { wide, short, width, height, bottom, margin, top, body, head } = layout;
    const [first] = story.projects;
    const { bands, thinnest, spent } = bandsFor(stage);
    const thinnestLabel = Math.max(0.03, 26 / height);
    const tilt = height * (wide ? 0.05 : 0.022);
    // Each edge leans evenly about its middle, so the area under it stays exact.
    const lean = (/** @type {number} */ share, /** @type {number} */ x) => height * (1 - share)
      + clamp(share * 20) * (tilt * (1 - (2 * x) / width) + 3 * Math.sin((x / width) * 2 * Math.PI + moment.drift * 0.8));
    const below = (/** @type {number} */ share) => ({
      points: /** @type {import('../types').Point[]} */ ([
        ...Array.from({ length: 33 }, (_, i) => [(width * i) / 32, lean(share, (width * i) / 32)]),
        [width, height], [0, height],
      ]),
    });
    const tops = bands.map((_, i) => bands.slice(i).reduce((sum, band) => sum + band.share * spring(band.since, 0.6, 0.75), 0));
    const rests = bands.map((_, i) => bands.slice(i).reduce((sum, band) => sum + band.share, 0));

    /** @type {TextMark[]} */
    const marks = [];
    const title = setTitle(stage, first.name);
    const start = top + title.size * (wide ? (short ? 0.5 : 0.55) : 0.72);
    title.rows.forEach((text, row) => {
      const k = spring(t - 0.85 - row * 0.12, 0.62, 0.74);
      marks.push({
        text,
        x: margin - title.size * 0.04 - (1 - k) * title.size * 0.5,
        y: start + row * title.size * 0.88,
        size: title.size,
        weight: Math.round(mix(520, 300, clamp(k)) / 10) * 10,
        face: 'display',
        alpha: smooth((t - 0.85 - row * 0.12) / 0.3),
      });
    });
    const titleEnd = start + (title.rows.length - 1) * title.size * 0.88;
    const room = width - margin * 2;
    const number = sizeOf(story, first.spent, against(first).budget);
    const size = number ? type.fit(number, layout.number * (wide ? 0.7 : 0.72), 350, room * (wide ? 0.5 : 1)) : 0;
    const numberY = titleEnd + (wide ? height * 0.07 + size * 0.8 : body * 1.5 + size);
    if (number) marks.push(...type.words(number, margin - size * 0.03, numberY, size, FAR, t - 2, { weight: 350 }));
    const overBand = bands.find(band => band.colour === COLOURS.ember);
    const overShown = Boolean(overBand && overBand.share > thinnestLabel);
    const setDetail = (/** @type {boolean} */ brief) =>
      type.body(describe(story, first, { overShown, brief }), margin, numberY + body * 1.7, body, wide ? room * 0.6 : room, t - 2.4);
    const floor = bands.length ? lean(rests[0], margin + 60) - body * 0.8 : bottom;
    const detail = setDetail(false);
    marks.push(...(detail.end > floor && number ? setDetail(true) : detail));

    bands.forEach((band, i) => {
      if (band.share <= (band.value === undefined ? thinnestLabel : thinnest)) return;
      const right = wide && i === bands.length - 1 && band.value === undefined;
      const x = right ? width - margin : margin;
      const upper = lean(rests[i], right ? x - 60 : x + 60);
      const lower = i + 1 < bands.length ? lean(rests[i + 1], right ? x - 60 : x + 60) : Math.min(height, bottom + 8);
      const thick = lower - upper;
      const plain = band.value === undefined;
      const wanted = clamp(thick * 0.42, 13, body * 1.1);
      const name = type.cut(band.name, wanted, 450, plain ? FAR : room * 0.6, 'text');
      const textSize = type.fit(name, wanted, 450, plain ? room : room * 0.6, 'text');
      const y = (upper + lower) / 2 + textSize * 0.34;
      marks.push(...type.body(name, x, y, textSize, FAR, t - 3 - i * 0.4, { right }));
      if (plain || !band.value) return;
      const after = type.width(`${name}  `, textSize, 450, 'text');
      const valueSize = type.fit(band.value, Math.min(story.amounts ? head * 1.1 : textSize, thick * 0.55), 400, room - after);
      marks.push(...type.words(band.value, margin + after, y, valueSize, FAR, t - 3.1 - i * 0.4, story.amounts ? {} : { face: 'text', weight: 450 }));
    });

    return {
      shapes: [
        { path: block(0, 0, width, height), colour: COLOURS.rose, warm: true, amount: spent },
        ...bands.map(({ colour, warm, amount }, i) => ({ path: below(tops[i]), colour, warm, amount })),
      ],
      marks,
    };
  },
};
