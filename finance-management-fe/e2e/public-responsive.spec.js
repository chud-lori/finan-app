// @ts-check
const { test, expect } = require('@playwright/test');

const PAGES = ['/', '/about', '/help', '/contact', '/privacy', '/terms', '/security', '/login', '/register'];
const WIDTHS = [320, 360, 375, 390, 414, 430, 768, 1024, 1280, 1440];

test.use({ contextOptions: { reducedMotion: 'reduce' } });
test.beforeEach(({ isMobile }) => test.skip(isMobile, 'this file sets its own widths'));

for (const path of PAGES) {
  test(`${path} fits every screen from 320 to 1440 pixels`, async ({ page }) => {
    await page.goto(path, { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      document.querySelectorAll('main details').forEach((node) => { node.setAttribute('open', ''); });
      // Sections further down wait off to the side until they are scrolled to.
      document.querySelectorAll('[class*="reveal"]').forEach((node) => { node.classList.add('visible'); /** @type {HTMLElement} */ (node).style.transition = 'none'; });
    });
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      const problems = await page.evaluate(async (touch) => {
        // Text sized by the window keeps its old measurements until the next frame.
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const found = [];
        const wide = document.documentElement.scrollWidth - window.innerWidth;
        if (wide > 0) found.push(`page is ${wide}px too wide`);
        for (const node of document.querySelectorAll('h1, h2, h3, p, li, a, button, summary, input')) {
          const box = node.getBoundingClientRect();
          const name = `${node.tagName} "${(node.textContent || node.getAttribute('aria-label') || '').trim().slice(0, 30)}"`;
          if (!box.width || node.matches('.sr-only') || !node.checkVisibility({ visibilityProperty: true })) continue;
          if (box.left < -1 || box.right > window.innerWidth + 1) found.push(`${name} runs off the screen`);
          if (/^(H\d|P|A|BUTTON)$/.test(node.tagName) && node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).display !== 'inline' && getComputedStyle(node).textOverflow !== 'ellipsis') found.push(`${name} is clipped`);
          // A link inside a sentence is as tall as its line, which is allowed.
          if (touch && node.matches('header a, header button, footer a, main nav a, main summary') && box.height < 43.5) found.push(`${name} is ${Math.round(box.height)}px tall`);
        }
        return found;
      }, width < 768);
      expect(problems, `at ${width}px`).toEqual([]);
    }
  });
}

for (const width of [320, 430]) {
  test(`the menu opens, fits and leads somewhere at ${width} pixels`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width, height: 568 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.goto('/privacy');
    await page.getByRole('button', { name: 'Menu' }).tap();
    const last = page.getByRole('banner').getByRole('link', { name: 'Start for free' });
    await expect(last).toBeInViewport({ ratio: 1 });
    await page.getByRole('banner').getByRole('link', { name: 'Help' }).tap();
    await expect(page).toHaveURL(/\/help$/);
    await expect(last).toBeHidden();
    await page.locator('main summary').nth(1).tap();
    await expect(page.locator('main details').nth(1)).toHaveAttribute('open', '');
    await context.close();
  });
}
