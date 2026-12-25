// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const bill = { merchant: 'city water', category: 'electricity', typicalAmount: 15.99, monthlyEquivalent: 16, cadence: 'monthly', intervalDays: 30, nextDue: '2026-05-20', priceHistory: [] };
const salary = { id: 'a', description: '<b>Pay</b> for the first half of June', amount: 1200, category: 'salary', type: 'income', time: '2026-06-01T09:00:00Z', transaction_timezone: 'UTC' };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('username', 'sam'));
  await page.clock.setFixedTime(new Date('2026-06-15T12:00:00Z'));
  await page.route(/\/api\//, (route) => {
    const { pathname } = new URL(route.request().url());
    const data = pathname.endsWith('/recurring')
      ? { recurring: [bill], count: 1, monthlyTotal: 16, frequent: [], alerts: [{ type: 'missing', merchant: bill.merchant, category: bill.category, expected: 15.99 }] }
      : pathname.endsWith('/api/transaction')
        ? { transactions: [salary], balance: { amount: 900 }, total: 1, page: 1, totalPages: 1 }
        : /\/(auth\/check|profile)$/.test(pathname)
          ? { user: { name: 'sam' }, preferences: { currency: 'USD', numberFormat: 'dot' } }
          : null;
    return route.fulfill({
      status: data ? 200 : 404,
      headers: {
        'access-control-allow-origin': new URL(route.request().frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
      },
      json: { status: 1, message: '', data },
    });
  });
});

const description = (page) => page.getByPlaceholder('e.g. Grocery shopping');

test('a missing bill opens a filled form, and only once', async ({ page }) => {
  await page.goto('/insights');
  const log = page.getByRole('button', { name: 'Log City water' });
  await expect(log).toHaveCount(2);
  await log.first().click();

  await expect(page).toHaveURL(/\/add$/);
  await expect(page.getByLabel('Amount')).toHaveValue('15.99');
  await expect(description(page)).toHaveValue('City water');
  await expect(page.getByRole('button', { name: 'Electricity' })).toBeVisible();
  await expect(page.getByText(/15 Jun 2026/).first()).toBeVisible();

  await page.goBack();
  await expect(log.first()).toBeVisible();
  await page.getByRole('link', { name: /^Add/ }).filter({ visible: true }).click();
  await expect(description(page)).toHaveValue('');
});

test('repeating a transaction copies everything but the date', async ({ page }) => {
  await page.goto('/dashboard');
  for (const width of [768, 800, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    const table = page.getByRole('table').locator('..');
    expect(await table.evaluate(el => el.scrollWidth - el.clientWidth), `table overflow at ${width}px`).toBe(0);
  }
  await page.getByRole('button', { name: /^Repeat <b>Pay/ }).filter({ visible: true }).click();

  await expect(page).toHaveURL(/\/add$/);
  await expect(page.getByLabel('Amount')).toHaveValue('1,200');
  await expect(description(page)).toHaveValue(salary.description);
  await expect(page.getByRole('button', { name: 'Salary' })).toBeVisible();
  await expect(page.getByText(/15 Jun 2026/).first()).toBeVisible();
});
