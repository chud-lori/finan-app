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

test('opening another page tries a failed check again', async ({ page }) => {
  answer = (route) => route.abort();
  await page.goto('/add');
  await expect(notice(page)).toBeVisible();
  answer = json(200);
  await page.locator('a[href="/analytics"]:visible').first().click();
  await expect(page).toHaveURL(/\/analytics$/);
  await expect(page.getByRole('heading', { name: 'Analytics', level: 1 })).toBeVisible();
});

test('a refused session still goes to login and comes back afterwards', async ({ page }) => {
  answer = json(401);
  await page.goto('/add?from=home');
  await expect(page).toHaveURL(/\/login\?next=%2Fadd%3Ffrom%3Dhome$/);
  expect(await username(page)).toBeNull();
});

/** Lists the paths asked for from now on. @param {import('@playwright/test').Page} page */
const watchRequests = (page) => {
  /** @type {string[]} */
  const paths = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/')) paths.push(pathname);
  });
  return paths;
};
const checks = (paths) => paths.filter((path) => path === '/api/auth/check').length;
/** The phone hides the bar's links, so the click goes to the link itself. */
const follow = (page, path) => page.locator(`header a[href="${path}"]`).first().dispatchEvent('click');

test('a signed-out visit asks for the session and nothing else', async ({ page }) => {
  await page.evaluate(() => localStorage.clear());
  answer = json(401);
  const paths = watchRequests(page);
  await page.goto('/insights?view=month');
  await expect(page).toHaveURL(/\/login\?next=%2Finsights%3Fview%3Dmonth$/);
  await page.waitForLoadState('networkidle');
  expect(paths).toEqual(['/api/auth/check']);
});

test('moving between pages checks the session once and keeps the bar', async ({ page }) => {
  const paths = watchRequests(page);
  await page.goto('/add');
  await expect(form(page)).toBeVisible();
  await page.locator('header').evaluate((bar) => { bar.dataset.kept = 'yes'; });
  for (const [path, title] of [['/projects', 'Projects'], ['/recommendation', 'Planner']]) {
    await follow(page, path);
    await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
  }
  await expect(page.locator('header[data-kept="yes"]')).toHaveCount(1);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();
  expect(checks(paths)).toBe(1);
});

test('a server that never answers ends in a retry', async ({ page }) => {
  await page.clock.install();
  let release = () => {};
  answer = () => new Promise((resolve) => { release = () => resolve(undefined); });
  await page.goto('/add');
  await expect(page.locator('.animate-pulse').first()).toBeVisible();
  await page.clock.runFor(16_000);
  await expect(notice(page)).toBeVisible();
  release();
  answer = json(200);
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(form(page)).toBeVisible();
});

test('a new page opens at its top after a short scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto('/profile');
  await expect(page.getByRole('button', { name: 'Edit' }).first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 40));
  expect(await page.evaluate(() => window.scrollY)).toBe(40);
  await follow(page, '/add');
  await expect(form(page)).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('the bar shows a changed name on the next page', async ({ page }) => {
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Edit' }).first().click();
  answer = async (route) => {
    const renamed = route.request().method() === 'PATCH' || route.request().url().endsWith('/auth/check');
    await route.fulfill({
      headers: {
        'access-control-allow-origin': new URL(route.request().frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'PATCH',
      },
      json: { status: 1, message: '', data: renamed ? { name: 'alex', user: { name: 'alex' } } : {} },
    });
  };
  await page.getByRole('button', { name: 'Save' }).first().click();
  await expect(page.getByText('alex').first()).toBeVisible();
  await follow(page, '/projects');
  await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();
  await expect(page.locator('button[aria-label="alex, account menu"]')).toHaveCount(1);
});
