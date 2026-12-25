// Runs in the browser. It imports the drawing modules directly and measures what they put on a canvas.
import { chapterById, lengthOf } from '/lib/recap/chapters/index.js';
import { contrast, css } from '/lib/recap/colour.js';
import { formatCount, formatCurrency } from '/lib/format.js';
import { YEARS, yearRecap } from '/lib/recap/fixtures.js';
import { areaAt, controlsAt, drawFrame, inkFor, paintScene } from '/lib/recap/frame.js';
import { monthScale, labelScale } from '/lib/recap/layout.js';
import { buildStory } from '/lib/recap/story.js';
import { drawMark } from '/lib/recap/type.js';
import { loadRecapFonts } from '/lib/recapFonts.js';

const PAD = 60;
const VISIBLE = 110;
const CURRENCY = { rupiah: 'IDR' };

const canvasOf = (width, height) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d', { willReadFrequently: true });
};

const storyOf = (year, amounts) => {
  const currency = CURRENCY[year] ?? 'USD';
  return buildStory(YEARS[year], {
    amounts,
    formatAmount: value => formatCurrency(value, currency, 'dot'),
    formatCount: value => formatCount(value, currency, 'dot'),
  });
};

// The part of the canvas a mark can reach, so that only that part is read back.
const reach = (ctx, mark, width, height) => {
  if (mark.arc) return [0, 0, width + 2 * PAD, height + 2 * PAD];
  const across = Math.min(ctx.measureText(mark.text).width + mark.size, width + 2 * PAD);
  const start = { left: 0, start: 0, center: 0.5, right: 1 }[mark.align ?? 'left'] * across;
  const left = Math.max(0, Math.floor(PAD + mark.x - start - mark.size * 0.5));
  const top = Math.max(0, Math.floor(PAD + mark.y - mark.size * 1.2));
  const right = Math.min(width + 2 * PAD, Math.ceil(left + across + mark.size));
  const bottom = Math.min(height + 2 * PAD, Math.ceil(PAD + mark.y + mark.size * 0.6));
  return [left, top, Math.max(1, right - left), Math.max(1, bottom - top)];
};

// Every word at rest, drawn alone: inside the window, clear of other words, readable on what lies under it.
const inspectWords = (frame, { width, height, bare }, chapters) => {
  const ctx = canvasOf(width + 2 * PAD, height + 2 * PAD);
  const owner = new Int16Array(ctx.canvas.width * ctx.canvas.height);
  const words = frame.marks.filter(mark => 'text' in mark && !mark.fading && mark.alpha > 0.02);
  const problems = [];
  let lowest = 21;
  words.forEach((mark, index) => {
    if (mark.alpha < 0.98) problems.push(`"${mark.text}" is not at rest`);
    if (mark.size < 11) problems.push(`"${mark.text}" is ${mark.size.toFixed(1)} px`);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.save();
    ctx.translate(PAD, PAD);
    drawMark(ctx, { ...mark, alpha: 1 }, [0, 0, 0]);
    const [left, top, across, down] = reach(ctx, mark, width, height);
    ctx.restore();
    const { data } = ctx.getImageData(left, top, across, down);
    let [seen, cut, touching] = [0, 0, null];
    for (let i = 0; i < across * down; i++) {
      if (data[i * 4 + 3] < VISIBLE) continue;
      seen++;
      const [px, py] = [left + (i % across), top + Math.floor(i / across)];
      const [x, y] = [px - PAD, py - PAD];
      if (x < 2 || y < 2 || x > width - 3 || y > height - 3) cut++;
      const cell = py * ctx.canvas.width + px;
      if (owner[cell]) touching = words[owner[cell] - 1].text;
      owner[cell] = index + 1;
      if (seen % 23 === 1) {
        const area = areaAt(frame, x + 0.5, y + 0.5);
        if (area) lowest = Math.min(lowest, contrast(inkFor(area), area.colour));
      }
    }
    if (cut) problems.push(`"${mark.text}" is cut off`);
    if (touching !== null) problems.push(`"${mark.text}" touches "${touching}"`);
    if (!seen && mark.text.trim()) problems.push(`"${mark.text}" is not drawn`);
  });
  if (!bare) {
    const { layout } = frame;
    const { y, soundX } = controlsAt(layout);
    const zones = {
      'progress marks': [layout.margin - 4, y - 10, layout.margin + chapters * 15 + 34, y + 10],
      buttons: [soundX - 24, y - 24, width, y + 24],
    };
    for (const [name, [x1, y1, x2, y2]] of Object.entries(zones)) {
      let hits = 0;
      for (let row = Math.floor(y1); row < y2; row++) {
        for (let x = Math.floor(x1); x < x2; x++) if (owner[(row + PAD) * ctx.canvas.width + x + PAD]) hits++;
      }
      if (hits) problems.push(`words under the ${name}`);
    }
  }
  if (lowest < 4.5) problems.push(`contrast ${lowest.toFixed(2)}`);
  return problems;
};

// How far the painted areas are from the amounts they stand for, in points of the window.
const measureAreas = (id, story, frame, { width, height }) => {
  const { shapes } = frame.layers[frame.layers.length - 1];
  const ctx = canvasOf(width, height);
  paintScene(ctx, { shapes, marks: [] });
  const { data } = ctx.getImageData(0, 0, width, height);
  const names = [...new Set(shapes.map(s => css(s.colour)))];
  const colours = names.map(name => shapes.find(s => css(s.colour) === name).colour);
  const count = names.map(() => 0);
  for (let i = 0; i < data.length; i += 4) {
    let [best, nearest] = [0, Infinity];
    colours.forEach((colour, c) => {
      const distance = Math.abs(colour[0] - data[i]) + Math.abs(colour[1] - data[i + 1]) + Math.abs(colour[2] - data[i + 2]);
      if (distance < nearest) [best, nearest] = [c, distance];
    });
    count[best]++;
  }
  const window = width * height;
  const share = test => names.reduce((sum, name, i) => sum + (test(shapes.find(s => css(s.colour) === name)) ? count[i] : 0), 0) / window;
  const gaps = [];
  if (id === 'spending' || id === 'projects') {
    const whole = shapes.reduce((sum, s) => sum + (s.amount ?? 0), 0);
    names.forEach((name, i) => {
      const amount = shapes.filter(s => css(s.colour) === name).reduce((sum, s) => sum + (s.amount ?? 0), 0);
      gaps.push(count[i] / window - amount / whole);
    });
  }
  const column = width / story.months.length / window;
  const highest = Math.max(story.highest, ...story.months.map(m => m.income));
  if (id === 'standout') gaps.push(share(s => s.warm) - story.expense * monthScale(frame.layout, story.highest) * column);
  if (id === 'label') {
    const under = shapes.filter(s => s.warm).slice(1);
    gaps.push(share(s => under.includes(s)) - story.expense * labelScale(frame.layout, highest) * column);
  }
  if (id === 'goals') {
    story.goals.forEach((goal, i) => {
      const [y1, y2] = [Math.ceil((height * i) / story.goals.length), Math.floor((height * (i + 1)) / story.goals.length)];
      const filled = shapes.filter(s => s.amount !== undefined)[i].colour;
      let cells = 0;
      for (let cell = y1 * width; cell < y2 * width; cell++) {
        const distance = filled.reduce((sum, value, channel) => sum + Math.abs(value - data[cell * 4 + channel]), 0);
        if (distance < 60) cells++;
      }
      gaps.push(cells / ((y2 - y1) * width) - goal.part);
    });
  }
  return Math.max(0, ...gaps.map(Math.abs)) * 100;
};

// The year either names its rings or says one sentence. It must not start with one and end with the other.
const inspectNames = (ctx, story, view) => {
  const chapter = story.chapters.indexOf('spending');
  if (chapter < 0) return [];
  const saysSentence = (t) => {
    const { marks } = drawFrame(ctx, story, { chapter, t, drift: t }, view);
    return marks.some(mark => mark.text === 'took' && mark.alpha > 0);
  };
  const last = saysSentence(lengthOf('spending'));
  return [4.6, 5, 5.5, 6, 7].filter(t => saysSentence(t) !== last).map(t => `spending changes its labels at ${t}`);
};

const momentsOf = (id, story, bare) => {
  const end = lengthOf(id);
  if (id !== 'standout') return [{ t: end }];
  const wrong = story.options.find(option => option !== story.standout.index);
  if (bare) return [{ t: end, pick: undefined }];
  return [{ t: end, pick: undefined }, { t: end, pick: wrong }, { t: end, pick: story.standout.index }, { t: 4, pick: null }];
};

export const inspectYear = async (year, { sizes, amounts, bare = false, safe }) => {
  await loadRecapFonts();
  const story = storyOf(year, amounts);
  const problems = [];
  let frames = 0;
  for (const [width, height] of sizes) {
    const ctx = canvasOf(width, height);
    const view = { width, height, bare, safe };
    problems.push(...inspectNames(ctx, story, view));
    story.chapters.forEach((id, chapter) => {
      for (const moment of momentsOf(id, story, bare)) {
        const frame = drawFrame(ctx, story, { chapter, drift: moment.t, ...moment }, view);
        const found = inspectWords(frame, view, story.chapters.length);
        const gap = moment.pick === null ? 0 : measureAreas(id, story, frame, view);
        if (gap > 0.4) found.push(`areas are ${gap.toFixed(2)} points off`);
        problems.push(...found.map(text => `${id} ${width}x${height} ${moment.pick === null ? 'question ' : ''}${text}`));
        frames++;
      }
    });
  }
  return { problems, frames };
};

// The question of every length of year and every answer, with the other expensive months early or late in the year.
export const inspectQuestions = async (sizes) => {
  await loadRecapFonts();
  const problems = new Set();
  let frames = 0;
  for (let count = 3; count <= 12; count++) {
    for (let answer = 0; answer < count; answer++) {
      for (const slope of [-10, 10]) {
        const spending = Array.from({ length: count }, (_, i) => i === answer ? 9000 : 4000 + slope * i);
        const story = buildStory(yearRecap({ spending }), { formatAmount: String, formatCount: String });
        for (const [width, height] of sizes) {
          const view = { width, height };
          const moment = { chapter: story.chapters.indexOf('standout'), t: 4, drift: 4, pick: null };
          const found = inspectWords(drawFrame(canvasOf(width, height), story, moment, view), view, story.chapters.length);
          found.forEach(text => problems.add(`${count} months, ${width}x${height}: ${text}`));
          frames++;
        }
      }
    }
  }
  return { problems: [...problems], frames };
};

export const paintMoment = async (year, id, { t, width, height, amounts = true, bare = false, safe, pick }) => {
  await loadRecapFonts();
  const story = storyOf(year, amounts);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  document.body.replaceChildren(canvas);
  drawFrame(canvas.getContext('2d'), story, { chapter: story.chapters.indexOf(id), t: t ?? lengthOf(id), drift: t ?? lengthOf(id), pick }, { width, height, bare, safe });
};

export const chaptersOf = (year, amounts) => storyOf(year, amounts).chapters.map(id => chapterById(id).id);

// The longest and the usual time to draw one frame, with the browser free to breathe between them.
export const timeFrames = async (year, { width, height }) => {
  await loadRecapFonts();
  const story = storyOf(year, true);
  const ctx = canvasOf(width, height);
  const times = [];
  for (let chapter = 0; chapter < story.chapters.length; chapter++) {
    for (let t = 0; t < lengthOf(story.chapters[chapter]); t += 0.2) {
      await new Promise(requestAnimationFrame);
      const start = performance.now();
      drawFrame(ctx, story, { chapter, t, drift: t }, { width, height });
      times.push(performance.now() - start);
    }
  }
  times.sort((a, b) => a - b);
  return { usual: times[Math.floor(times.length / 2)], late: times[Math.floor(times.length * 0.95)] };
};
