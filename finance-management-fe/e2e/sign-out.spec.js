// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const SAVED = {
  username: 'sam', currency: 'USD', gam_health_ack_band: 'healthy',
  'gam_budget_dismissed_2026-12': '1', year_recap_hidden_2026_12: '1', theme: 'light',
};

/** @param {import('@playwright/test').Page} page @param {(path: string) => number} statusOf */
async function open(page, statusOf) {
  await page.route(/\/api\//, (route) => {
    const status = statusOf(new URL(route.request().url()).pathname);
    if (status === 0) return route.abort();
    return route.fulfill({
      status,
      headers: {
        'access-control-allow-origin': new URL(route.request().frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': '*',
      },
      json: {
        status: status === 200 ? 1 : 0, message: '',
        data: { user: { name: 'sam', username: 'sam' }, account: { hasPassword: true }, sessions: [], connectors: [] },
      },
    });
  });
  await page.goto('/privacy');
  await page.evaluate((saved) => Object.entries(saved).forEach(([key, value]) => localStorage.setItem(key, value)), SAVED);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Security & account' })).toBeVisible();
}

/** @param {import('@playwright/test').Page} page */
async function logOut(page) {
  const mobile = page.getByRole('main').getByRole('button', { name: 'Log out', exact: true });
  if (!await mobile.isVisible()) await page.getByRole('banner').getByRole('button', { name: /sam/i }).click();
  await page.getByRole('button', { name: 'Log out', exact: true }).filter({ visible: true }).click();
}

const savedKeys = (/** @type {import('@playwright/test').Page} */ page) => page.evaluate(() => Object.keys(localStorage));

for (const status of [0, 500]) {
  test(`a log out that failed (${status || 'no network'}) says so and stays`, async ({ page }) => {
    await open(page, (path) => (path.endsWith('/logout') ? status : 200));
    await logOut(page);
    await expect(page.getByText('Could not log out, so you are still signed in.')).toBeVisible();
    await expect(page).toHaveURL(/\/settings$/);
    expect(await savedKeys(page)).toEqual(expect.arrayContaining(['username', 'gam_health_ack_band']));
  });
}

for (const status of [200, 401]) {
  test(`a log out answered with ${status} forgets the person`, async ({ page }) => {
    let signedOut = false;
    await open(page, (path) => {
      if (path.endsWith('/logout')) { signedOut = true; return status; }
      return signedOut ? 401 : 200;
    });
    await logOut(page);
    await expect(page).toHaveURL(/\/login$/);
    expect(await savedKeys(page)).toEqual(['theme']);

    await page.goBack();
    await expect(page).toHaveURL(/\/(login|privacy)/);
  });
}

test('logging out everywhere, changing the password and deleting the account forget the person too', async ({ page }) => {
  const paths = [
    async () => {
      await page.getByRole('button', { name: 'Sign out all', exact: true }).click();
      await page.getByRole('button', { name: 'Cancel' }).locator('..').getByRole('button', { name: 'Sign out all' }).click();
    },
    async () => {
      await page.getByRole('button', { name: 'Change password' }).click();
      for (const field of await page.locator('input[type="password"]').all()) await field.fill('long-enough-1');
      await page.locator('form button[type="submit"]').click();
    },
    async () => {
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await page.getByRole('dialog').locator('input').fill('long-enough-1');
      await page.getByRole('button', { name: 'Cancel' }).locator('..').getByRole('button', { name: 'Delete' }).click();
    },
  ];
  for (const leave of paths) {
    await page.unrouteAll();
    await open(page, () => 200);
    await leave();
    await expect(page).toHaveURL(/\/login$/);
    expect(await savedKeys(page)).toEqual(['theme']);
  }
});
