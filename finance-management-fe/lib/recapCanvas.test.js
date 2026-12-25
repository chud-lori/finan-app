import { describe, it, expect } from 'vitest';
import { formatCount, formatCurrency } from './format';
import { drawSlide, PALETTES } from './recapCanvas';
import { buildYearRecapSlides } from './yearRecapSlides';
import { yearRecap } from './yearRecapFixture';

// Records what is drawn, with a fixed glyph width in place of a real font.
const recorder = () => {
  const texts = [];
  const rects = [];
  const px = (font) => Number(font.match(/([\d.]+)px/)[1]);
  return {
    texts, rects, font: '10px x', fillStyle: '', textAlign: 'left', textBaseline: '', globalAlpha: 1,
    measureText(text) { return { width: text.length * px(this.font) * 0.6 }; },
    fillText(text, x, y) {
      const { width } = this.measureText(text);
      const start = this.textAlign === 'right' ? x - width : x;
      texts.push({ text, start, end: start + width, top: y - px(this.font) / 2, bottom: y + px(this.font) / 2, alpha: this.globalAlpha });
    },
    fillRect(x, y, width, height) { rects.push({ x, y, width, height, color: this.fillStyle }); },
  };
};

const slidesIn = (currency, scale = 1) => {
  const recap = yearRecap();
  recap.tiles.forEach(t => {
    if (t.format === 'currency') { t.value *= scale; t.baseline = t.baseline && t.baseline * scale; t.floor = t.floor && t.floor * scale; }
  });
  recap.materialityFloor *= scale;
  recap.months.forEach(m => { m.expense *= scale; });
  recap.topCategories.forEach(c => { c.total *= scale; });
  return buildYearRecapSlides(recap, {
    formatAmount: (v) => formatCurrency(v, currency), formatCount: (v) => formatCount(v, currency),
  });
};

const draw = (slide, t, size) => {
  const ctx = recorder();
  drawSlide(ctx, slide, t, PALETTES.light, size);
  return ctx;
};
const EXPORT = { width: 720, height: 1280 };
const bars = (ctx) => ctx.rects.filter(r => r.color === PALETTES.light.bar);

describe('drawSlide', () => {
  it('keeps every line and bar inside the frame, even for very long amounts', () => {
    const sizes = [EXPORT, { width: 320, height: 420 }, { width: 390, height: 700 }, { width: 844, height: 250 }];
    for (const size of sizes) {
      for (const slide of [...slidesIn('USD'), ...slidesIn('IDR', 98_765_432)]) {
        const ctx = draw(slide, 1, size);
        for (const t of ctx.texts) {
          expect(t.start, t.text).to.be.at.least(0);
          expect(t.end, t.text).to.be.at.most(size.width);
          expect(t.top, t.text).to.be.at.least(0);
          expect(t.bottom, t.text).to.be.at.most(size.height);
        }
        for (const bar of bars(ctx)) expect(bar.x + bar.width).to.be.at.most(size.width);
      }
    }
  });

  it('draws the same frame for the same t', () => {
    for (const slide of slidesIn('USD')) {
      const [a, b] = [draw(slide, 0.13, EXPORT), draw(slide, 0.13, EXPORT)];
      expect(a.texts).toEqual(b.texts);
      expect(a.rects).toEqual(b.rects);
    }
  });

  it('starts with no bar length and finishes at full length and full opacity', () => {
    const slide = slidesIn('USD').find(s => s.id === 'categories');
    expect(bars(draw(slide, 0, EXPORT)).every(b => b.width === 0)).to.equal(true);
    const end = draw(slide, 1, EXPORT);
    expect(bars(end)[0].width).to.be.closeTo(720 - 2 * 56, 0.01);
    expect(end.texts.every(t => t.alpha === 1)).to.equal(true);
  });

  it('draws a bar for each covered month and none for the others', () => {
    const slide = slidesIn('USD').find(s => s.id === 'months');
    expect(bars(draw(slide, 1, EXPORT))).to.have.length(11);
  });

  it('survives a frame with no size yet', () => {
    expect(() => draw(slidesIn('USD')[0], 1, { width: 0, height: 0 })).not.to.throw();
  });
});
