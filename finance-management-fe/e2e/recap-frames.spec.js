// @ts-check
// Looks at finished frames of every kind of year: words cut off or touching, low contrast, areas that do not match.
const { test, expect } = require('@playwright/test');
const { openModules } = require('./support/serveModules');

const PHONES = [[390, 844], [360, 640], [844, 390]];
const DESKTOPS = [[768, 1024], [1440, 900]];
const VIDEO = [[390, 693]];
const NOTCH = { top: 47, right: 0, bottom: 34, left: 0 };
const YEARS = ['full', 'plain', 'withLastYear', 'soFar', 'overspent', 'intoDebt', 'threeMonths', 'noIncome', 'noSpending', 'nothingAtAll', 'mostlySaved', 'rupiah', 'longNames'];

/** @param {import('@playwright/test').Page} page @param {string} year @param {object} options */
const inspect = async (page, year, options) => {
  await openModules(page);
  return page.evaluate(async ([name, settings]) => {
    const { inspectYear } = await import(/** @type {any} */ ('/e2e/support/inspectFrame.js'));
    return inspectYear(name, settings);
  }, /** @type {const} */ ([year, options]));
};

test.describe('Frames of the year story', () => {
  test.skip(({ isMobile }) => isMobile, 'The sizes are set here, one browser is enough');

  for (const year of YEARS) {
    test(`${year}, on phones`, async ({ page }) => {
      const { problems, frames } = await inspect(page, year, { sizes: PHONES, amounts: true });
      expect(frames).toBeGreaterThan(0);
      expect(problems).toEqual([]);
    });
    test(`${year}, on larger screens and under a notch`, async ({ page }) => {
      const large = await inspect(page, year, { sizes: DESKTOPS, amounts: true });
      const notch = await inspect(page, year, { sizes: [[390, 844]], amounts: true, safe: NOTCH });
      expect([...large.problems, ...notch.problems]).toEqual([]);
    });
    test(`${year}, in the video with and without amounts`, async ({ page }) => {
      const shown = await inspect(page, year, { sizes: VIDEO, amounts: true, bare: true });
      const hidden = await inspect(page, year, { sizes: VIDEO, amounts: false, bare: true });
      expect([...shown.problems, ...hidden.problems]).toEqual([]);
    });
  }

  test('the months to guess from never touch', async ({ page }) => {
    await openModules(page);
    const { problems, frames } = await page.evaluate(async (sizes) => {
      const { inspectQuestions } = await import(/** @type {any} */ ('/e2e/support/inspectFrame.js'));
      return inspectQuestions(sizes);
    }, [...PHONES.slice(0, 2), [320, 568], [1440, 900]]);
    expect(frames).toBeGreaterThan(500);
    expect(problems).toEqual([]);
  });

  test('a frame is drawn well within its time', { tag: '@timing' }, async ({ page }) => {
    await openModules(page);
    const { late } = await page.evaluate(async () => {
      const { timeFrames } = await import(/** @type {any} */ ('/e2e/support/inspectFrame.js'));
      return timeFrames('full', { width: 390, height: 844 });
    });
    expect(late).toBeLessThan(16);
  });
});
