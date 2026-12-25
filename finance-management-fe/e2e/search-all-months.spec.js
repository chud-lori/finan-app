// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const row = (description, time) => ({
  id: description, description, amount: 40, category: 'home', type: 'expense', time, transaction_timezone: 'UTC',
});
const old = row('Plumber visit', '2025-03-10T10:00:00Z');
const recent = row('Lunch', '2026-06-02T10:00:00Z');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('username', 'sam'));
  await page.clock.setFixedTime(new Date('2026-06-15T12:00:00Z'));
  await page.route(/\/api\//, async (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    const all = searchParams.get('scope') === 'all';
    // The wide search answers last, as it can on a large ledger.
    if (all) await new Promise(resolve => setTimeout(resolve, 400));
    const found = !searchParams.get('search') ? [recent] : all ? [old] : [];
    const data = pathname.endsWith('/api/transaction')
      ? { transactions: found, balance: { amount: 900 }, total: found.length, page: 1, totalPages: 1, monthlyIncome: 75, monthlyExpense: 25, monthlyBudget: 0 }
      : pathname.endsWith('/active-months') ? { months: ['2026-06', '2025-03'] }
      : { user: { name: 'sam' }, preferences: { currency: 'USD', numberFormat: 'dot' } };
    return route.fulfill({
      headers: {
        'access-control-allow-origin': new URL(route.request().frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
      },
      json: { status: 1, message: '', data },
    }).catch(() => {});
  });
  await page.goto('/dashboard');
});

const visible = (page, text) => page.getByText(text, { exact: true }).filter({ visible: true });

test('a search covers every month until told otherwise', async ({ page }) => {
  const scope = page.getByRole('button', { name: 'All months' });
  await expect(visible(page, 'Lunch')).toBeVisible();
  await expect(scope).toHaveCount(0);

  await page.getByPlaceholder('Search description…').fill('plumber');
  await expect(visible(page, 'Plumber visit')).toBeVisible();
  await expect(page.getByText(/10 Mar 2025/).filter({ visible: true })).toBeVisible();
  await expect(scope).toHaveAttribute('aria-pressed', 'true');
  await expect(visible(page, '$75')).toBeVisible();

  await scope.click();
  await expect(page.getByText('No results for “plumber” in this month')).toBeVisible();

  await page.getByPlaceholder('Search description…').fill('');
  await expect(visible(page, 'Lunch')).toBeVisible();
});

test('a slow wide search cannot replace the narrower one that followed it', async ({ page }) => {
  await expect(visible(page, 'Lunch')).toBeVisible();
  const wide = page.waitForRequest(/scope=all/);
  await page.getByPlaceholder('Search description…').fill('plumber');
  await wide;
  await page.getByRole('button', { name: 'All months' }).click();
  await page.waitForTimeout(700);
  await expect(page.getByText('No results for “plumber” in this month')).toBeVisible();
});

test('the toolbar fits at every width', async ({ page }) => {
  await page.getByPlaceholder('Search description…').fill('plumber');
  await expect(visible(page, 'Plumber visit')).toBeVisible();
  for (const width of [360, 390, 640, 700, 768, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    const box = await page.getByPlaceholder('Search description…').boundingBox();
    expect(box?.width, `search box at ${width}px`).toBeGreaterThan(110);
    const last = await page.getByRole('button', { name: /^Description/ }).boundingBox();
    expect((last?.x ?? 0) + (last?.width ?? 0), `sort buttons at ${width}px`).toBeLessThanOrEqual(width);
  }
});
