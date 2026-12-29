// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

test('a new user sets a starting balance, then corrects it', async ({ page }) => {
  let balance = 0;
  await page.addInitScript(() => localStorage.setItem('username', 'sam'));
  await page.route(/\/api\//, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith('/profile/balance') && route.request().method() === 'PUT') balance = route.request().postDataJSON().amount;
    const data = pathname.endsWith('/api/transaction')
      ? { transactions: [], balance: { amount: balance }, total: 0, page: 1, totalPages: 1 }
      : { user: { name: 'sam' }, preferences: { currency: 'USD', numberFormat: 'dot' } };
    return route.fulfill({
      headers: {
        'access-control-allow-origin': new URL(route.request().frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'PUT',
      },
      json: { status: 1, message: '', data },
    });
  });
  await page.goto('/dashboard');

  await page.getByRole('button', { name: 'Set your starting balance' }).click();
  const field = page.getByLabel('How much do you have right now?');
  await expect(field).toBeFocused();
  await expect(field).toHaveAccessibleDescription(/If you forgot an entry, add it instead\.$/);
  await expect(page.getByRole('button', { name: 'Update balance' })).toBeDisabled();
  await field.pressSequentially('2000.50');
  await expect(page.getByText('$2,000.50 more than recorded.')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(field).toHaveCount(0);
  await expect(page.getByText('$2,000.50', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Correct your balance' }).click();
  await field.pressSequentially('1900.50');
  await expect(page.getByText('$100 less than recorded.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('$2,000.50', { exact: true })).toBeVisible();
  expect(balance).toBe(2000.5);
});
