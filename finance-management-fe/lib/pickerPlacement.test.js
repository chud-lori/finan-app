import { describe, it, expect } from 'vitest';
import { pickerPlacement, PANEL_WIDTH } from './pickerPlacement';

const VIEWPORT = { width: 1440, height: 900 };
const DATE_ONLY_HEIGHT = 360;

const fieldAt = (top, left = 60, width = 590, height = 44) => ({
  top, left, width, height, bottom: top + height, right: left + width,
});

describe('pickerPlacement', () => {
  it('opens downward when the space below fits the panel', () => {
    const pos = pickerPlacement(fieldAt(170), VIEWPORT, DATE_ONLY_HEIGHT);
    expect(pos.top).to.equal(220);
    expect(pos.bottom).to.equal(undefined);
  });

  it('opens upward when below is too tight and above is roomier', () => {
    const pos = pickerPlacement(fieldAt(700), VIEWPORT, DATE_ONLY_HEIGHT);
    expect(pos.bottom).to.equal(206);
    expect(pos.top).to.equal(undefined);
  });

  it('stays downward when neither side fits but below has more room', () => {
    const shortViewport = { width: 1440, height: 400 };
    const pos = pickerPlacement(fieldAt(100), shortViewport, DATE_ONLY_HEIGHT);
    expect(pos.top).to.equal(150);
  });

  it('anchors an upward panel by its bottom, so the height guess cannot misplace it', () => {
    const field = fieldAt(700);
    const short = pickerPlacement(field, VIEWPORT, DATE_ONLY_HEIGHT);
    const tall  = pickerPlacement(field, VIEWPORT, 450);
    expect(short.bottom).to.equal(tall.bottom);
  });

  it('clamps left so the panel never runs past the right edge', () => {
    const narrow = { width: 420, height: 900 };
    const pos = pickerPlacement(fieldAt(170, 300, 100), narrow, DATE_ONLY_HEIGHT);
    expect(pos.left + PANEL_WIDTH).to.be.at.most(narrow.width - 8);
  });

  it('keeps the panel inside the left gutter when the field starts off screen', () => {
    const pos = pickerPlacement(fieldAt(170, -40), VIEWPORT, DATE_ONLY_HEIGHT);
    expect(pos.left).to.equal(8);
  });

  it('never returns a negative left on a viewport narrower than the panel', () => {
    const tiny = { width: 280, height: 900 };
    const pos = pickerPlacement(fieldAt(170, 20, 240), tiny, DATE_ONLY_HEIGHT);
    expect(pos.left).to.be.at.least(0);
  });
});
