// @ts-check
import { clamp, mix, smooth } from './motion';

/** @typedef {import('./types').Path} Path @typedef {import('./types').Point} Point
 *  @typedef {import('./types').Ctx} Ctx */

/** @param {number} x @param {number} y @param {number} width @param {number} height @returns {Path} */
export const block = (x, y, width, height) => ({ rect: [x, y, width, height] });

/** @param {number} x @param {number} y @param {number} radius @returns {Path} */
export const disc = (x, y, radius) => ({ disc: [x, y, Math.max(0, radius)] });

/** @param {Ctx} ctx @param {Path} path */
export const trace = (ctx, path) => {
  if ('rect' in path) ctx.rect(...path.rect);
  else if ('round' in path) ctx.roundRect(...path.round);
  else if ('disc' in path) {
    const [x, y, radius] = path.disc;
    ctx.moveTo(x + radius, y);
    ctx.arc(x, y, radius, 0, Math.PI * 2);
  } else {
    path.points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
  }
};

/** @param {Point[]} points @param {number} x @param {number} y */
const insidePolygon = (points, x, y) => {
  let inside = false;
  let previous = points[points.length - 1];
  for (const point of points) {
    const [ax, ay] = previous;
    const [bx, by] = point;
    if ((ay > y) !== (by > y) && x < ((ax - bx) * (y - by)) / (ay - by) + bx) inside = !inside;
    previous = point;
  }
  return inside;
};

/** @param {Path} path @param {number} x @param {number} y */
export const contains = (path, x, y) => {
  if ('disc' in path) return Math.hypot(x - path.disc[0], y - path.disc[1]) <= path.disc[2];
  if ('points' in path) return insidePolygon(path.points, x, y);
  const [left, top, width, height] = 'rect' in path ? path.rect : path.round;
  return x >= left && x <= left + width && y >= top && y <= top + height;
};

/** @param {number} width @param {number} height @param {number} cx @param {number} cy @param {number} radius */
const discInside = (width, height, cx, cy, radius) => {
  const strips = 96;
  const step = width / strips;
  let area = 0;
  for (let i = 0; i < strips; i++) {
    const x = (i + 0.5) * step - cx;
    const square = radius * radius - x * x;
    if (square <= 0) continue;
    const half = Math.sqrt(square);
    area += Math.max(0, Math.min(height, cy + half) - Math.max(0, cy - half)) * step;
  }
  return area;
};

// The radius at which a disc round (cx, cy) covers exactly this share of the screen.
/** @param {number} width @param {number} height @param {number} cx @param {number} cy @param {number} share */
export const radiusFor = (width, height, cx, cy, share) => {
  if (share <= 0) return 0;
  const farX = Math.max(Math.abs(cx), Math.abs(width - cx));
  const farY = Math.max(Math.abs(cy), Math.abs(height - cy));
  let high = Math.hypot(farX, farY);
  if (share >= 1) return high + 2;
  let low = Math.max(0, high - Math.hypot(width, height) - 1);
  const wanted = share * width * height;
  for (let i = 0; i < 20; i++) {
    const middle = (low + high) / 2;
    if (discInside(width, height, cx, cy, middle) < wanted) low = middle;
    else high = middle;
  }
  return high;
};

/** @typedef {{ share: number } & Partial<import('./types').Shape>} Field
 *  @typedef {{ x: number, y: number, radius: number }} Ring */

// Rings round one moving centre. Each edge trails the one inside it by a moment.
/** @param {{ width: number, height: number }} layout @param {Field[]} fields
 *  @param {(t: number) => Point} centre @param {number} t
 *  @returns {{ rings: Ring[], shapes: import('./types').Shape[] }} */
export const ringFields = ({ width, height }, fields, centre, t) => {
  const last = fields.length - 1;
  let covered = 0;
  const rings = fields.map(({ share }, i) => {
    covered += share;
    const [x, y] = centre(Math.max(0, t - 0.03 * i));
    return { x, y, radius: radiusFor(width, height, x, y, i === last ? 1 : covered) };
  });
  const shapes = fields
    .map(({ share, colour = [0, 0, 0], warm, ink, amount }, i) => ({
      share, colour, warm, ink, amount,
      path: i === last ? block(0, 0, width, height) : disc(rings[i].x, rings[i].y, rings[i].radius),
    }))
    .filter(({ share }, i) => share > 1e-5 || i === last)
    .reverse();
  return { rings, shapes };
};

/** @typedef {{ angle: number, distance: number }} Seat */

/** @param {{ width: number, height: number }} layout @param {number} x @param {number} y @returns {Seat} */
export const seat = ({ width, height }, x, y) => ({
  angle: Math.atan2(y - height / 2, x - width / 2),
  distance: Math.hypot(x - width / 2, y - height / 2),
});

// A centre on its way from one seat to another, with a slow drift.
/** @param {{ width: number, height: number }} layout @param {Seat} from @param {Seat} to
 *  @param {number} k @param {number} drift @returns {Point} */
export const swing = ({ width, height }, from, to, k, drift) => {
  const angle = mix(from.angle, to.angle, k) + 0.02 * Math.sin(drift * 0.9);
  const distance = Math.exp(mix(Math.log(from.distance), Math.log(to.distance), k))
    * (1 + 0.018 * Math.sin(drift * 0.63 + 1));
  return [width / 2 + Math.cos(angle) * distance, height / 2 + Math.sin(angle) * distance];
};

const BEND = 0.46;

// Monthly amounts as one soft edge. Each bend is even about the border between two months, so the
// area under the edge is exactly the sum. `joined` (0 to 1) also joins the last month to the first.
/** @param {number[]} values @param {number} position @param {number} [joined] */
export const levelAt = (values, position, joined = 0) => {
  const last = values.length - 1;
  const u = clamp(position, 0, values.length - 0.0001);
  const month = Math.floor(u);
  const within = u - month;
  const rising = within < BEND;
  const falling = within > 1 - BEND;
  if (joined && ((month === 0 && rising) || (month === last && falling))) {
    const border = (values[0] + values[last]) / 2;
    const k = smooth(0.5 + (0.5 * (month === 0 ? within : 1 - within)) / BEND);
    return mix(values[month], mix(border, values[month], (k - 0.5) * 2), joined);
  }
  if (rising && month > 0) return mix(values[month - 1], values[month], smooth(0.5 + (0.5 * within) / BEND));
  if (falling && month < last) return mix(values[month], values[month + 1], smooth((0.5 * (within - 1 + BEND)) / BEND));
  return values[month];
};

/** @param {number} months */
const steps = (months) => Array.from({ length: months * 36 + 1 }, (_, i) => i / 36);

/** @param {number} months @param {(position: number) => number} upper @param {(position: number) => number} lower
 *  @param {(position: number, value: number) => Point} at @returns {Path} */
export const between = (months, upper, lower, at) => {
  const across = steps(months);
  return {
    points: [
      ...across.map(u => at(u, upper(u))),
      ...across.reverse().map(u => at(u, lower(u))),
    ],
  };
};

/** @param {number[]} values @param {(position: number, value: number) => Point} at @param {number} [joined] @returns {Path} */
export const under = (values, at, joined) => between(values.length, u => levelAt(values, u, joined), () => 0, at);
