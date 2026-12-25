// @ts-check
import { chapterById, lengthOf } from './chapters/index';
import { COLOURS, css, inkOn } from './colour';
import { block, contains, disc, trace } from './geometry';
import { layoutFor } from './layout';
import { clamp, smooth, spring } from './motion';
import { createType, drawMark } from './type';

/** @typedef {import('./types').Ctx} Ctx @typedef {import('./types').Shape} Shape
 *  @typedef {import('./types').Scene} Scene @typedef {import('./types').Mark} Mark
 *  @typedef {import('./types').Moment} Moment @typedef {import('./types').Layout} Layout
 *  @typedef {import('./types').Path} Path @typedef {import('./types').Frame} Frame
 *  @typedef {import('./types').Story} Story */

const EVERYWHERE = block(-1e4, -1e4, 3e4, 3e4);

/** @param {Shape} shape */
export const inkFor = (shape) => shape.ink ?? inkOn(shape.colour, shape.warm);

/** @param {Ctx} ctx @param {Path} path */
const clipTo = (ctx, path) => {
  ctx.beginPath();
  trace(ctx, path);
  ctx.clip();
};

/** @param {Ctx} ctx @param {Path} path */
const clipOut = (ctx, path) => {
  ctx.beginPath();
  trace(ctx, EVERYWHERE);
  trace(ctx, path);
  ctx.clip('evenodd');
};

// Neighbouring areas that take the same ink, so a letter across their border is set in one go.
/** @param {Shape[]} shapes */
const groupByInk = (shapes) => {
  /** @type {Array<{ ink: import('./types').Rgb, shapes: Shape[] }>} */
  const groups = [];
  for (const shape of shapes) {
    const ink = inkFor(shape);
    const last = groups[groups.length - 1];
    if (last && css(last.ink) === css(ink)) last.shapes.push(shape);
    else groups.push({ ink, shapes: [shape] });
  }
  return groups;
};

// Fills the areas, then sets the words once for each ink, so an edge can cross a number and it still reads.
/** @param {Ctx} ctx @param {Scene} scene @param {Path} [clip] */
const paint = (ctx, { shapes, marks }, clip) => {
  ctx.save();
  if (clip) clipTo(ctx, clip);
  for (const shape of shapes) {
    ctx.fillStyle = css(shape.colour);
    ctx.beginPath();
    trace(ctx, shape.path);
    ctx.fill();
  }
  const groups = groupByInk(shapes);
  groups.forEach(({ ink, shapes: own }, i) => {
    ctx.save();
    ctx.beginPath();
    own.forEach(shape => trace(ctx, shape.path));
    ctx.clip();
    groups.slice(i + 1).forEach(group => group.shapes.forEach(shape => clipOut(ctx, shape.path)));
    marks.forEach(mark => drawMark(ctx, mark, ink));
    ctx.restore();
  });
  ctx.restore();
};

/** @param {Ctx} ctx @param {number} x @param {number} y */
const closeIcon = (ctx, x, y) => {
  ctx.moveTo(x - 6, y - 6);
  ctx.lineTo(x + 6, y + 6);
  ctx.moveTo(x + 6, y - 6);
  ctx.lineTo(x - 6, y + 6);
};

/** @param {Ctx} ctx @param {number} x @param {number} y @param {boolean} [muted] */
const soundIcon = (ctx, x, y, muted) => {
  ctx.beginPath();
  [[-9, -3], [-5.5, -3], [-1, -7], [-1, 7], [-5.5, 3], [-9, 3]].forEach(([dx, dy]) => ctx.lineTo(x + dx, y + dy));
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  if (muted) {
    ctx.moveTo(x + 3.5, y - 3);
    ctx.lineTo(x + 9.5, y + 3);
    ctx.moveTo(x + 9.5, y - 3);
    ctx.lineTo(x + 3.5, y + 3);
    return;
  }
  ctx.arc(x + 0.5, y, 5, -0.8, 0.8);
  ctx.moveTo(x + 6.5, y - 6.6);
  ctx.arc(x + 0.5, y, 9, -0.8, 0.8);
};

/** Where the two buttons sit, from the right edge and the top. @param {Layout} layout */
export const controlsAt = ({ width, safe }) => ({
  y: safe.top + 28,
  closeX: width - safe.right - 28,
  soundX: width - safe.right - 76,
});

/** @param {Layout} layout @param {Story} story @param {Moment} moment @returns {Mark[]} */
const controls = (layout, story, { chapter, t, paused, muted, focused }) => {
  const { margin, unit } = layout;
  const { y, closeX, soundX } = controlsAt(layout);
  const size = clamp(unit, 1, 1.3);
  /** @type {Mark[]} */
  const marks = [];
  const add = (/** @type {number} */ alpha, /** @type {(ctx: Ctx) => void} */ draw) => marks.push({ alpha, draw });
  let x = margin;
  story.chapters.forEach((id, i) => {
    const left = x;
    if (i !== chapter) {
      add(i < chapter ? 1 : 0.45, (ctx) => {
        ctx.beginPath();
        ctx.arc(left + 3 * size, y, 1.8 * size, 0, Math.PI * 2);
        ctx.fill();
      });
      x += 11 * size;
      return;
    }
    const length = 28 * size;
    if (paused) {
      add(1, (ctx) => {
        ctx.fillRect(left + 9 * size, y - 5.5 * size, 3.2 * size, 11 * size);
        ctx.fillRect(left + 16 * size, y - 5.5 * size, 3.2 * size, 11 * size);
      });
    } else {
      const track = (/** @type {number} */ long) => (/** @type {Ctx} */ ctx) => {
        ctx.beginPath();
        ctx.roundRect(left, y - 1.5 * size, long, 3 * size, 2);
        ctx.fill();
      };
      add(0.3, track(length));
      add(1, track(Math.max(3, length * clamp(t / lengthOf(id)))));
    }
    x += length + 5 * size;
  });
  if (focused) {
    const end = x;
    add(0.8, (ctx) => {
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(margin - 9, y - 13, end - margin + 13, 26, 13);
      ctx.stroke();
    });
  }
  add(0.85, (ctx) => {
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    closeIcon(ctx, closeX, y);
    ctx.stroke();
    soundIcon(ctx, soundX, y, muted);
    ctx.stroke();
  });
  return marks;
};

/** @param {Scene} scene @param {Mark[]} marks @returns {Scene} */
const withMarks = (scene, marks) => ({ ...scene, marks: [...scene.marks, ...marks] });

// The words of the chapter before, on their way out over the first moments of this one.
/** @param {Scene} old @param {string} id @param {number} t @returns {Mark[]} */
const leaving = (old, id, t) => {
  const alpha = 1 - smooth(t / (id === 'closing' ? 0.2 : 0.4));
  if (alpha <= 0) return [];
  return old.marks
    .filter(mark => !('text' in mark) || (mark.role !== 'label' && !(id === 'spending' && mark.role === 'hero')))
    .map(mark => ({ ...mark, alpha: mark.alpha * alpha, fading: true }));
};

// Draws one moment of the story. The same arguments always give the same picture.
/** @param {Ctx} ctx @param {Story} story @param {Moment} moment @param {{ width: number, height: number,
 *  safe?: import('./types').Safe, bare?: boolean }} view @returns {Frame} */
export const drawFrame = (ctx, story, moment, { width, height, safe, bare }) => {
  const layout = layoutFor(width, height, { safe, bare });
  const type = createType(ctx);
  const { chapter, t } = moment;
  const id = story.chapters[chapter];
  const current = chapterById(id);
  const previous = story.chapters[chapter - 1] ?? null;
  const buttons = bare ? [] : controls(layout, story, moment);
  /** @type {import('./types').Layer[]} */
  const layers = [];
  const add = (/** @type {Scene} */ scene, /** @type {Path|undefined} */ clip) => {
    paint(ctx, withMarks(scene, buttons), clip);
    layers.push({ shapes: scene.shapes, clip });
  };

  ctx.save();
  ctx.textBaseline = 'alphabetic';
  let scene = current.draw({ story, layout, type, t, moment, previous });
  /** @type {Path|undefined} */
  let clip;
  if (previous && t < 1.5) {
    const length = lengthOf(previous);
    const pick = previous === 'standout' && moment.pick === null ? undefined : moment.pick;
    const old = chapterById(previous).draw({
      story, layout, type, t: length,
      moment: { ...moment, chapter: chapter - 1, t: length, pick },
      previous: story.chapters[chapter - 2] ?? null,
    });
    if (current.continues?.includes(previous)) {
      const marks = leaving(old, id, t);
      if (scene.inset) scene = { ...scene, inset: { ...scene.inset, scene: withMarks(scene.inset.scene, marks) } };
      else scene = withMarks(scene, marks);
    } else {
      const [x, y] = current.from ? current.from(layout, story, previous) : [width / 2, height / 2];
      const far = Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) * 1.04;
      const first = spring(t, 0.46, 0.95);
      const second = spring(t - 0.12, 0.46, 0.95);
      const cover = current.cover ?? 'pink';
      add(old, undefined);
      if (first < 0.985) {
        add({
          shapes: [{ path: block(0, 0, width, height), colour: COLOURS[cover], warm: cover === 'pink' || cover === 'rose' }],
          marks: [],
        }, disc(x, y, far * first));
      }
      if (second < 0.985) clip = disc(x, y, far * second);
    }
  }
  add(scene, clip);
  if (scene.inset) {
    ctx.save();
    if (clip) clipTo(ctx, clip);
    add(scene.inset.scene, scene.inset.path);
    ctx.restore();
  }
  ctx.restore();
  return {
    layout,
    layers,
    marks: [...scene.marks, ...(scene.inset?.scene.marks ?? [])],
    buttons: scene.buttons,
  };
};

// The area on top at one point: what a button or a word there stands on.
/** @param {Frame} frame @param {number} x @param {number} y @returns {Shape|null} */
export const areaAt = ({ layers }, x, y) => {
  for (const { shapes, clip } of [...layers].reverse()) {
    if (clip && !contains(clip, x, y)) continue;
    const shape = [...shapes].reverse().find(({ path }) => contains(path, x, y));
    if (shape) return shape;
  }
  return null;
};

/** @param {Ctx} ctx @param {Scene} scene */
export const paintScene = (ctx, scene) => {
  ctx.textBaseline = 'alphabetic';
  paint(ctx, scene);
};
