// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

async function mockApi(page, answer) {
  await page.addInitScript(() => localStorage.setItem('username', 'sam'));
  await page.route(/\/api\//, (route) => {
    const url = new URL(route.request().url());
    const data = answer(url)
      ?? (/\/(auth\/check|profile)$/.test(url.pathname) ? { user: { name: 'sam' }, preferences: { currency: 'USD', numberFormat: 'dot' } } : null);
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

test('the budget card says what is left per day, for this month only', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-11T09:00:00'));
  let spent = 360;
  await mockApi(page, ({ pathname }) => {
    if (pathname.endsWith('/active-months')) return { months: ['2026-05', '2026-06'] };
    if (!pathname.endsWith('/api/transaction')) return null;
    return { transactions: [], balance: { amount: 900 }, total: 0, page: 1, totalPages: 1, monthlyExpense: spent, monthlyBudget: 600 };
  });
  await page.goto('/dashboard');
  const perDay = page.getByText('About $12 a day until the month ends');
  await expect(page.getByText('$240 remaining')).toBeVisible();
  await expect(perDay).toBeVisible();

  await page.getByRole('button', { name: 'Jun 2026' }).click();
  await page.getByRole('button', { name: 'May 2026' }).click();
  await expect(page.getByText(/a day until/)).toHaveCount(0);
  await expect(page.getByText('$240 remaining')).toBeVisible();

  spent = 700;
  await page.reload();
  await expect(page.getByText('$100 over budget')).toBeVisible();
  await expect(page.getByText(/a day until/)).toHaveCount(0);
});

test('an old Daily Budget link opens the planner', async ({ page }) => {
  await mockApi(page, () => null);
  await page.goto('/recommendation?tool=daily');
  await expect(page.getByRole('heading', { name: 'Can I Afford This?' })).toBeVisible();
  await expect(page.getByText('Daily Budget')).toHaveCount(0);
});

test('the runway insight and the cash flow card read one answer', async ({ page }) => {
  let asked = 0;
  await mockApi(page, ({ pathname }) => {
    if (!pathname.endsWith('/transaction/runway')) return null;
    asked += 1;
    return {
      mode: 'rolling', status: 'tight', regularIncome: false, currentBalance: 500, discretionaryDaily: 20,
      billsBeforeIncome: [], billsTotal: 0, priceChanges: [], safeToSpend: 500, runwayDays: 25, horizonDays: 120,
      projection: { horizonDays: 90, points: [{ date: '2026-06-11', balance: 500 }], bills: [], checkpoints: [] },
    };
  });
  await page.goto('/insights');
  await expect(page.locator('#runway').getByText('in 25 days', { exact: true })).toBeVisible();
  await expect(page.getByText(/Your balance runs out in 25 days, counting/)).toBeVisible();
  expect(asked).toBe(1);
});
