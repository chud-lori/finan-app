// @ts-check

/**
 * @typedef {import('./yearRecapSlides').Slide} Slide
 * @typedef {import('./yearRecapSlides').SlideRow} SlideRow
 * @typedef {CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D} Context
 * @typedef {{ background: string, ink: string, muted: string, bar: string,
 *   neutral: string, positive: string, negative: string }} Palette
 * @typedef {{ width: number, height: number }} Size
 * @typedef {{ height: number, gap: number, draw: (y: number) => void }} Block
 */

/** @type {{ light: Palette, dark: Palette }} */
export const PALETTES = {
  light: {
    background: '#f9fafb', ink: '#111827', muted: '#4b5563', bar: '#0d9488',
    neutral: '#0d9488', positive: '#047857', negative: '#be123c',
  },
  dark: {
    background: '#0f172a', ink: '#f1f5f9', muted: '#94a3b8', bar: '#14b8a6',
    neutral: '#2dd4bf', positive: '#34d399', negative: '#fb7185',
  },
};

const FONT = 'ui-sans-serif, system-ui, sans-serif';

/** @param {number} t @param {number} start @param {number} length @returns {number} */
const easeOut = (t, start, length) => {
  const progress = Math.min(Math.max((t - start) / length, 0), 1);
  return 1 - (1 - progress) ** 3;
};

/** @param {Context} ctx @param {number} px @param {number} weight */
const setFont = (ctx, px, weight) => { ctx.font = `${weight} ${px}px ${FONT}`; };

// Splits on a plain space only, so the no-break space inside a formatted amount holds.
/** @param {Context} ctx @param {string} text @param {number} maxWidth @returns {string[]} */
const wrap = (ctx, text, maxWidth) => {
  /** @type {string[]} */
  const lines = [];
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1];
    if (last !== undefined && ctx.measureText(`${last} ${word}`).width <= maxWidth) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      lines.push(word);
    }
  }
  return lines;
};

/** @param {Context} ctx @param {string} text
 *  @param {{ px: number, weight: number, maxWidth: number, maxLines: number }} box */
const fitText = (ctx, text, { px, weight, maxWidth, maxLines }) => {
  for (let size = px; ; size *= 0.94) {
    setFont(ctx, size, weight);
    const lines = maxLines === 1 ? [text] : wrap(ctx, text, maxWidth);
    const fits = lines.length <= maxLines && lines.every(line => ctx.measureText(line).width <= maxWidth);
    if (fits || size < 1) return { size, lines };
  }
};

/** @param {Context} ctx @param {string} text @param {number} maxWidth @returns {string} */
const ellipsize = (ctx, text, maxWidth) => {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 0 && ctx.measureText(`${text.slice(0, end)}…`).width > maxWidth) end -= 1;
  return `${text.slice(0, end)}…`;
};

/** @param {Context} ctx @param {Slide} slide @param {number} t @param {Palette} palette
 *  @param {number} unit @param {number} width @returns {Block[]} */
const layout = (ctx, slide, t, palette, unit, width) => {
  const left = 28 * unit;
  const maxWidth = width - left * 2;
  const right = left + maxWidth;
  const rows = slide.rows ?? [];
  /** @type {Block[]} */
  const blocks = [];
  /** @param {number} index @param {number} gap @returns {number} */
  const rowGap = (index, gap) => (index === rows.length - 1 ? 26 : gap) * unit;

  /** @param {string} text @param {{ px: number, weight: number, color: string, gap: number,
   *  maxLines: number, fade?: boolean }} style */
  const addText = (text, { px, weight, color, gap, maxLines, fade = false }) => {
    const { size, lines } = fitText(ctx, text, { px: px * unit, weight, maxWidth, maxLines });
    const lineHeight = size * 1.25;
    blocks.push({
      height: lineHeight * lines.length,
      gap: gap * unit,
      draw: (y) => {
        ctx.globalAlpha = fade ? easeOut(t, 0.2, 0.1) : 1;
        setFont(ctx, size, weight);
        ctx.fillStyle = color;
        ctx.textAlign = 'left';
        lines.forEach((line, i) => ctx.fillText(line, left, y + lineHeight * (i + 0.5)));
        ctx.globalAlpha = 1;
      },
    });
  };

  /** @param {SlideRow} row @param {number} index @param {number} x @param {number} y @param {number} room */
  const drawBar = (row, index, x, y, room) => {
    if (row.width === undefined) return;
    const length = Math.max(row.width * room, 2 * unit) * easeOut(t, index * 0.015, 0.2);
    ctx.fillStyle = palette.bar;
    ctx.fillRect(x, y, length, 12 * unit);
  };

  /** @param {SlideRow} row @param {number} index */
  const addRow = (row, index) => {
    blocks.push({
      height: (row.width === undefined ? 24 : 40) * unit,
      gap: rowGap(index, 16),
      draw: (y) => {
        const middle = y + 12 * unit;
        const detailWidth = rows.some(r => r.detail) ? 48 * unit : 0;
        const value = fitText(ctx, row.value ?? '', {
          px: 17 * unit, weight: 700, maxWidth: (maxWidth - detailWidth) * 0.65, maxLines: 1,
        });
        ctx.fillStyle = palette.ink;
        ctx.textAlign = 'right';
        ctx.fillText(value.lines[0], right - detailWidth, middle);
        const valueWidth = ctx.measureText(value.lines[0]).width;
        setFont(ctx, 16 * unit, 500);
        ctx.fillStyle = palette.muted;
        ctx.fillText(row.detail ?? '', right, middle);
        ctx.fillStyle = palette.ink;
        ctx.textAlign = 'left';
        ctx.fillText(ellipsize(ctx, row.label, maxWidth - detailWidth - valueWidth - 12 * unit), left, middle);
        drawBar(row, index, left, y + 28 * unit, maxWidth);
      },
    });
  };

  const addCompactRows = () => {
    const values = rows.map(row => fitText(ctx, row.value ?? '', {
      px: 15 * unit, weight: 700, maxWidth: maxWidth * 0.4, maxLines: 1,
    }));
    const valueRoom = Math.max(...values.map(({ size, lines }) => {
      setFont(ctx, size, 700);
      return ctx.measureText(lines[0]).width;
    }));
    const barLeft = left + 40 * unit;
    const barRoom = right - barLeft - (valueRoom && valueRoom + 10 * unit);
    rows.forEach((row, index) => blocks.push({
      height: 18 * unit,
      gap: rowGap(index, 8),
      draw: (y) => {
        const middle = y + 9 * unit;
        setFont(ctx, 14 * unit, row.value ? 700 : 500);
        ctx.fillStyle = row.value ? palette.ink : palette.muted;
        ctx.textAlign = 'left';
        ctx.fillText(row.label, left, middle);
        drawBar(row, index, barLeft, y + 3 * unit, barRoom);
        setFont(ctx, values[index].size, 700);
        ctx.fillStyle = palette.ink;
        ctx.textAlign = 'right';
        ctx.fillText(values[index].lines[0], right, middle);
      },
    }));
  };

  const isCover = slide.id === 'title';
  addText(slide.title, { px: isCover ? 48 : 28, weight: 800, color: palette.ink, gap: 28, maxLines: isCover ? 2 : 4 });
  if (slide.compact) addCompactRows();
  else rows.forEach(addRow);
  if (slide.hero) {
    const { value, label, tone } = slide.hero;
    if (label) addText(label, { px: 17, weight: 500, color: palette.muted, gap: 0, maxLines: 1, fade: true });
    addText(value, { px: 48, weight: 800, color: palette[tone], gap: 8, maxLines: 1, fade: true });
  }
  for (const note of slide.notes ?? []) {
    addText(note, { px: 17, weight: 500, color: palette.muted, gap: 8, maxLines: 4, fade: true });
  }
  return blocks;
};

/** @param {Block[]} blocks @returns {number} */
const stackHeight = (blocks) => blocks.reduce((sum, { height, gap }) => sum + height + gap, 0);

// `t` runs from 0 to 1 over the slide, and 1 is its finished state.
/** @param {Context} ctx @param {Slide} slide @param {number} t @param {Palette} palette @param {Size} size */
export const drawSlide = (ctx, slide, t, palette, { width, height }) => {
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, width, height);
  if (!(width > 0 && height > 0)) return;
  ctx.textBaseline = 'middle';

  let unit = Math.min(width / 360, Math.max(height, 480) / 600);
  let blocks = layout(ctx, slide, t, palette, unit, width);
  const room = height * 0.94;
  if (stackHeight(blocks) > room) {
    unit *= room / stackHeight(blocks);
    blocks = layout(ctx, slide, t, palette, unit, width);
  }
  let y = (height - stackHeight(blocks)) / 2;
  for (const block of blocks) {
    block.draw(y);
    y += block.height + block.gap;
  }
};
