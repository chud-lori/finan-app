// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

/** @type {(route: import('@playwright/test').Route) => Promise<void>} */
let answer;

const json = (status) => (route) => route.fulfill({
  status,
  headers: {
    'access-control-allow-origin': new URL(route.request().frame().url()).origin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-headers': 'content-type',
  },
  json: { status: status === 200 ? 1 : 0, message: '', data: { user: { name: 'sam' } } },
});
const badGateway = (route) => route.fulfill({
  status: 502,
  headers: {
    'access-control-allow-origin': new URL(route.request().frame().url()).origin,
    'access-control-allow-credentials': 'true',
  },
  contentType: 'text/html',
  body: '<h1>502</h1>',
});

const username = (page) => page.evaluate(() => localStorage.getItem('username'));
const notice = (page) => page.getByRole('heading', { name: "Can't reach the server" });
const form = (page) => page.getByRole('heading', { name: 'Add Transaction' });

test.beforeEach(async ({ page }) => {
  await page.route(/\/api\//, (route) => answer(route));
  answer = json(200);
  await page.goto('/login');
  await page.evaluate(() => localStorage.setItem('username', 'sam'));
});

for (const [name, failure] of [['no network', (route) => route.abort()], ['a proxy error page', badGateway], ['a server error', json(500)]]) {
  test(`${name} offers a retry and keeps the user`, async ({ page }) => {
    answer = failure;
    await page.goto('/add?from=home');
    await expect(notice(page)).toBeVisible();
    expect(await username(page)).toBe('sam');

    answer = json(200);
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(form(page)).toBeVisible();
    await expect(page).toHaveURL(/\/add\?from=home$/);
  });
}

test('recovers by itself when the device comes back online', async ({ page }) => {
  answer = (route) => route.abort();
  await page.goto('/add');
  await expect(notice(page)).toBeVisible();
  answer = json(200);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(form(page)).toBeVisible();
});

test('a refused session still goes to login and comes back afterwards', async ({ page }) => {
  answer = json(401);
  await page.goto('/add?from=home');
  await expect(page).toHaveURL(/\/login\?next=%2Fadd%3Ffrom%3Dhome$/);
  expect(await username(page)).toBeNull();
});
