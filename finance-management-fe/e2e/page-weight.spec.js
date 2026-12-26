// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const RUNWAY = {
  mode: 'rolling', status: 'healthy', regularIncome: false, currentBalance: 3000, discretionaryDaily: 40,
  billsBeforeIncome: [], billsTotal: 0, priceChanges: [], safeToSpend: 1800, runwayDays: 75, horizonDays: 30,
  projection: {
    points: Array.from({ length: 31 }, (_, i) => ({ date: new Date(Date.UTC(2026, 5, 1 + i)).toISOString().slice(0, 10), balance: 3000 - 40 * i })),
    checkpoints: [{ day: 30, balance: 1800 }], dailyPace: 40, bills: [], income: [], incomeAssumed: false, overdueBills: [],
  },
};
const HISTORY = [5000, 5400].map((netWorth, i) => ({ yearMonth: `2026-0${i + 5}`, netWorth, assets: netWorth, liabilities: 0 }));

/** @param {import('@playwright/test').Page} page @param {{ signedIn?: boolean }} [options] */
async function mockApi(page, { signedIn = true } = {}) {
  if (signedIn) await page.addInitScript(() => localStorage.setItem('username', 'sam'));
  await page.route(/\/api\//, (route) => {
    const { pathname } = new URL(route.request().url());
    let data = null;
    if (/\/(auth\/check|auth\/google\/verify|profile)$/.test(pathname)) data = { user: { name: 'sam' }, preferences: { currency: 'USD', numberFormat: 'dot' } };
    if (pathname.endsWith('/transaction/runway')) data = RUNWAY;
    if (pathname.endsWith('/networth/history')) data = { history: HISTORY };
    return route.fulfill({
      headers: {
        'access-control-allow-origin': new URL(route.request().frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
      },
      json: { status: 1, message: '', data },
    });
  });
}

/** Stands in for Google's script and counts how often it is asked for. */
async function mockGoogle(page) {
  const seen = { count: 0 };
  await page.route(/accounts\.google\.com/, (route) => {
    seen.count += 1;
    return route.fulfill({
      contentType: 'text/javascript',
      body: `window.google = { accounts: { id: {
        initialize(options) { this.options = options; },
        renderButton(parent) {
          const button = document.createElement('button');
          button.textContent = 'Continue with Google';
          button.onclick = () => this.options.callback({ credential: 'test-credential' });
          parent.replaceChildren(button);
        },
      } } };`,
    });
  });
  return seen;
}

test('only the login page asks for the Google script', async ({ page }) => {
  const google = await mockGoogle(page);
  await mockApi(page);
  for (const path of ['/', '/privacy', '/unsubscribe', '/register', '/dashboard', '/insights', '/profile', '/settings']) {
    await page.goto(path);
    await expect(page.getByRole('heading').first()).toBeVisible();
    expect(google.count, path).toBe(0);
  }
});

test('the Google button still signs a person in, also when login opens from a link', async ({ page }) => {
  const google = await mockGoogle(page);
  await mockApi(page, { signedIn: false });
  await page.goto('/register');
  await page.locator('a[href="/login"]').first().click();
  const button = page.getByRole('button', { name: 'Continue with Google' });
  await expect(button).toBeVisible();
  expect(google.count).toBe(1);

  const sent = page.waitForRequest(/\/api\/auth\/google\/verify$/);
  await button.click();
  expect((await sent).postData()).toContain('test-credential');
  await expect(page).toHaveURL(/\/dashboard/);
});

for (const [path, text] of [['/insights', 'What this assumes'], ['/profile', 'Monthly trend']]) {
  test(`${path} shows before its chart code arrives and does not move when it does`, async ({ page }) => {
    let release = () => {};
    const held = new Promise((resolve) => { release = () => resolve(null); });
    let heldBack = 0;
    await page.route(/\/_next\/static\/.*\.js/, async (route) => {
      const response = await route.fetch();
      if ((await response.text()).includes('recharts-wrapper')) { heldBack += 1; await held; }
      await route.fulfill({ response }).catch(() => {});
    });
    await mockApi(page);
    await page.goto(path);

    const card = page.getByText(text).first();
    await expect(card).toBeVisible();
    await page.waitForLoadState('load');
    await expect.poll(() => heldBack).toBeGreaterThan(0);
    const chart = page.locator('svg.recharts-surface');
    await expect(chart).toHaveCount(0);
    const height = () => page.evaluate(() => document.documentElement.scrollHeight);
    await page.waitForTimeout(500);
    const before = await height();

    release();
    await expect(chart.first()).toBeVisible();
    expect(await height()).toBe(before);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
}

for (const [from, link, path, text, height] of /** @type {[string, string, string, string, number][]} */ ([
  ['/profile', '/insights', '/insights', 'What this assumes', 150],
  ['/insights', '/profile', '/profile', 'Monthly trend', 200],
])) {
  test(`${path} opened from a link keeps the page when its chart file does not download`, async ({ page }) => {
    await page.route(/\/_next\/static\/.*\.js/, async (route) => {
      const response = await route.fetch();
      if ((await response.text()).includes('recharts-wrapper')) return route.abort();
      return route.fulfill({ response }).catch(() => {});
    });
    await mockApi(page);
    await page.goto(from);
    const notice = page.getByText('This chart could not load. Reload the page to try again.');
    await expect(notice).toBeVisible();
    // Profile sits in the user menu on wide screens, so the click goes to the link itself.
    await page.locator(`a[href="${link}"]`).first().dispatchEvent('click');
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByText(text).first()).toBeVisible();
    await expect(notice).toBeVisible();
    expect((await notice.locator('..').boundingBox())?.height).toBe(height);
    await expect(page.getByText('Something went wrong')).toHaveCount(0);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
}
