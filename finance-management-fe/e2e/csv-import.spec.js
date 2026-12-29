// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

/** @param {import('@playwright/test').Page} page @param {object} result */
const importWith = async (page, result) => {
  await page.addInitScript(() => localStorage.setItem('username', 'sam'));
  await page.route(/\/api\//, (route) => {
    const { pathname } = new URL(route.request().url());
    const data = pathname.endsWith('/import/csv') ? result
      : { user: { name: 'sam', username: 'sam' }, preferences: { currency: 'USD', numberFormat: 'dot' }, identity: {}, categories: [] };
    return route.fulfill({
      headers: {
        'access-control-allow-origin': new URL(route.request().frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
      },
      json: { status: 1, message: '', data },
    }).catch(() => {});
  });
  await page.goto('/profile');
  await page.locator('input[type=file]').setInputFiles({
    name: 'march.csv', mimeType: 'text/csv', buffer: Buffer.from('Description,Amount,Type,Category,Date\nCoffee,4,expense,food,2026-03-02'),
  });
  await page.getByRole('button', { name: /^Import/ }).last().click();
};

const file = { filename: 'march.csv', total: 12, success: 5, skipped: 6, failed: 1, errors: ['Row 4: unknown type "Transfer", use income or expense'] };

test('says how many rows were already there', async ({ page }) => {
  await importWith(page, { files: [file], totalSuccess: 5, totalSkipped: 6, totalFailed: 1 });
  await expect(page.getByText('5 of 12 rows imported')).toBeVisible();
  await expect(page.getByText('6 rows were already in your transactions, so nothing was added twice.')).toBeVisible();
  await expect(page.getByText('Skipped', { exact: true })).toBeVisible();
  await expect(page.getByText('Rows with errors')).toBeVisible();
  await expect(page.locator('[data-toasts]').getByText('5 entries imported')).toBeVisible();
});

test('says so when the whole file was already there', async ({ page }) => {
  await importWith(page, { files: [{ ...file, success: 0, skipped: 12, failed: 0, errors: [] }], totalSuccess: 0, totalSkipped: 12, totalFailed: 0 });
  await expect(page.getByRole('heading', { name: 'Nothing new to import' })).toBeVisible();
});

test('leaves skipped rows out when there are none', async ({ page }) => {
  await importWith(page, { files: [{ ...file, success: 12, skipped: 0, failed: 0, errors: [] }], totalSuccess: 12, totalSkipped: 0, totalFailed: 0 });
  await expect(page.getByRole('heading', { name: 'Import complete!' })).toBeVisible();
  await expect(page.getByText('Skipped', { exact: true })).toHaveCount(0);
});
