// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

/** @param {import('@playwright/test').Page} page @param {boolean} installed */
async function openAnalytics(page, installed) {
  await page.addInitScript((standalone) => {
    localStorage.setItem('username', 'sam');
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query) => (query.includes('display-mode: standalone')
      ? /** @type {MediaQueryList} */ ({ matches: standalone, media: query, addEventListener() {}, removeEventListener() {} })
      : real(query));
  }, installed);
  await page.route(/\/api\//, (route) => route.fulfill({
    headers: {
      'access-control-allow-origin': new URL(route.request().frame().url()).origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'content-type',
    },
    json: { status: 1, message: '', data: { user: { name: 'sam' } } },
  }));
  await page.goto('/privacy');
  await page.goto('/analytics');
  await expect(page.getByRole('heading', { name: 'Analytics', level: 1 })).toBeVisible();
}

const notice = (page) => page.locator('#exit-toast');

for (const [name, userAgent, installed] of /** @type {[string, string, boolean][]} */ ([
  ['desktop', DESKTOP, false], ['an installed desktop app', DESKTOP, true],
  ['an installed iPhone app', IPHONE, true], ['an Android browser tab', ANDROID, false],
])) {
  test.describe(name, () => {
    test.use({ userAgent });
    test('one Back leaves the page', async ({ page }) => {
      await openAnalytics(page, installed);
      await page.goBack();
      await expect(page).toHaveURL(/\/privacy$/);
    });
  });
}

test.describe('the installed Android app', () => {
  test.use({ userAgent: ANDROID });
  test('the first Back asks before leaving', async ({ page }) => {
    await openAnalytics(page, true);
    await page.goBack();
    await expect(notice(page)).toHaveCSS('opacity', '1');
    await expect(page).toHaveURL(/\/analytics/);
  });
});
