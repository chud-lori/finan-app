// @ts-check
// Where a date picker panel sits. The panel is portalled to the body, because a card with
// overflow-hidden clips an absolutely positioned child at its own edge, so the viewport is
// the only thing left that can cut it off.

/**
 * @typedef {{ top: number, left: number, bottom: number }} AnchorRect
 * @typedef {{ width: number, height: number }} ViewportSize
 * @typedef {{ left: number, top?: number, bottom?: number }} PanelPosition
 */

export const PANEL_WIDTH = 300;
export const PANEL_GAP = 6;
export const VIEWPORT_MARGIN = 8;

// panelHeight only picks the side. An upward panel is anchored by its bottom, so a wrong
// guess can never place it off screen.
/** @param {AnchorRect} rect @param {ViewportSize} viewport @param {number} panelHeight @returns {PanelPosition} */
export function pickerPlacement(rect, viewport, panelHeight) {
  const roomBelow = viewport.height - rect.bottom;
  const openUp = roomBelow < panelHeight && rect.top > roomBelow;
  const rightmost = Math.max(VIEWPORT_MARGIN, viewport.width - PANEL_WIDTH - VIEWPORT_MARGIN);
  const left = Math.min(Math.max(VIEWPORT_MARGIN, rect.left), rightmost);

  return openUp
    ? { left, bottom: viewport.height - rect.top + PANEL_GAP }
    : { left, top: rect.bottom + PANEL_GAP };
}
