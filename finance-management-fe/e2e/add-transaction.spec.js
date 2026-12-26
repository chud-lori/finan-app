// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

async function open(page, preferences) {
  const saved = [];
  await page.addInitScript(() => localStorage.setItem('username', 'sam'));
  await page.route(/\/api\//, (route) => {
    const { pathname } = new URL(route.request().url());
    if (route.request().method() === 'POST') saved.push(route.request().postDataJSON());
    const data = pathname.endsWith('/profile') ? { preferences }
      : pathname.endsWith('/category') ? { categories: ['food'] }
      : { user: { name: 'sam' } };
    return route.fulfill({
      headers: {
        'access-control-allow-origin': new URL(page.url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
      },
      json: { status: 1, message: '', data },
    });
  });
  await page.goto('/add', { waitUntil: 'networkidle' });
  return saved;
}

async function fill(page, amount) {
  await page.getByLabel('Amount').pressSequentially(amount);
  await page.getByPlaceholder('e.g. Grocery shopping').fill('Lunch');
  await page.getByRole('button', { name: /Select or create a category/ }).click();
  await page.getByRole('listitem').filter({ hasText: 'Food' }).click();
}

test('saves cents in the account currency, as an expense by default', async ({ page }) => {
  const saved = await open(page, { currency: 'USD', numberFormat: 'dot' });
  await expect(page.getByLabel('Amount')).toHaveAttribute('inputmode', 'decimal');
  await fill(page, '1234.50');
  await expect(page.getByLabel('Amount')).toHaveValue('1,234.50');
  await page.getByRole('button', { name: 'Add Transaction', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ amount: 1234.5, currency: 'USD', type: 'expense', category: 'food' });
});

test('save and add another leaves a ready form', async ({ page }) => {
  const saved = await open(page, { currency: 'IDR', numberFormat: 'comma' });
  await expect(page.getByLabel('Amount')).toHaveAttribute('inputmode', 'numeric');
  await page.getByRole('button', { name: /Income/ }).first().click();
  for (const count of [1, 2]) {
    await fill(page, '1000');
    await expect(page.getByLabel('Amount')).toHaveValue('1,000');
    await page.getByRole('button', { name: 'Save and add another' }).click();
    await expect(page.getByLabel('Amount')).toHaveValue('');
    await expect(page.getByLabel('Amount')).toBeFocused();
    await page.getByLabel('Amount').blur();
    await expect(page.getByLabel('Amount')).toHaveValue('');
    expect(saved).toHaveLength(count);
  }
  await expect(page.getByText('Transaction added').first()).toBeVisible();
  await expect(page).toHaveURL(/\/add$/);
  expect(saved[1]).toMatchObject({ amount: 1000, currency: 'IDR', type: 'income' });
});
