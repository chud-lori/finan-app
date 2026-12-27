// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

/** 25 tagged entries of $10, newest first. `state.down` makes calls for the entries fail.
 * @param {import('@playwright/test').Page} page @param {{ down: boolean }} state */
const serve = async (page, state) => {
  let tagged = Array.from({ length: 25 }, (_, i) => ({
    id: `t${i + 1}`, description: `Entry ${i + 1}`, category: 'travel', type: 'expense', amount: 10, currency: 'USD', time: '2026-12-20T12:00:00Z', transaction_timezone: 'UTC',
  }));
  /** @type {string[]} */
  const saves = [];
  await page.addInitScript(() => { localStorage.setItem('username', 'sam'); localStorage.setItem('currency', 'USD'); });
  await page.route(/\/api\//, (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^.*\/api/, '');
    if (!['GET', 'OPTIONS'].includes(request.method())) saves.push(`${request.method()} ${path}`);
    const fails = state.down && path.startsWith('/projects/');
    let missing = false;
    /** @type {any} */
    let data = {};
    if (path === '/projects') {
      const spend = tagged.length * 10;
      data = { projects: [{ id: 'p1', name: 'Trip', budget: 0, startDate: '2026-12-01', endDate: null, closed: false, spend, savingsOutflow: 0, txCount: tagged.length, remaining: null, byCategory: spend ? [{ category: 'travel', total: spend }] : [] }] };
    } else if (path === '/projects/p1/transactions') {
      const number = Number(url.searchParams.get('page')), limit = Number(url.searchParams.get('limit'));
      data = { transactions: tagged.slice((number - 1) * limit, number * limit), total: tagged.length, page: number, totalPages: Math.ceil(tagged.length / limit) || 1 };
    } else if (request.method() === 'DELETE' && !fails) {
      missing = !tagged.some(t => path.endsWith(`/tag/${t.id}`));
      tagged = tagged.filter(t => !path.endsWith(`/tag/${t.id}`));
    }
    return route.fulfill({
      status: fails ? 500 : missing ? 404 : 200,
      headers: {
        'access-control-allow-origin': new URL(request.frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE',
      },
      json: { status: fails || missing ? 0 : 1, message: '', data },
    });
  });
  return { saves, keep: (/** @type {number} */ n) => { tagged = tagged.slice(0, n); } };
};

test('a project lists its entries, and removing one refreshes the totals without skipping any', async ({ page }) => {
  const api = await serve(page, { down: false });
  await page.goto('/projects');
  await page.getByRole('button', { name: 'Show transactions' }).click();
  const list = page.getByRole('group', { name: 'Transactions in Trip' });
  await expect(list.getByRole('listitem')).toHaveCount(20);
  await expect(list.getByText(/It stays in your transactions/)).toBeVisible();

  await list.getByRole('button', { name: 'Remove Entry 3 from Trip', exact: true }).click();
  await expect(page.getByText('24 transactions')).toBeVisible();
  await expect(page.getByText('$240').first()).toBeVisible();
  await expect(list).toBeFocused();
  expect(api.saves).toEqual(['DELETE /projects/p1/tag/t3']);

  await expect(async () => {
    await list.getByRole('button', { name: /Load more/ }).click({ timeout: 500 });
    await expect(list.getByRole('listitem')).toHaveCount(24, { timeout: 500 });
  }).toPass();
  const names = await list.getByRole('listitem').locator('p:first-child').allTextContents();
  expect(names).toEqual(Array.from({ length: 25 }, (_, i) => `Entry ${i + 1}`).filter(name => name !== 'Entry 3'));
  await expect(list.getByRole('button', { name: /Load more/ })).toHaveCount(0);
});

test('a failed load or removal says so and can be tried again', async ({ page }) => {
  const state = { down: true };
  const api = await serve(page, state);
  api.keep(1);
  await page.goto('/projects');
  await page.getByRole('button', { name: 'Show transactions' }).click();
  await expect(page.getByText('Could not load these transactions.')).toBeVisible();
  state.down = false;
  await page.getByRole('button', { name: 'Retry' }).click();
  const remove = page.getByRole('button', { name: 'Remove Entry 1 from Trip' });
  await expect(remove).toBeVisible();

  state.down = true;
  await remove.click();
  await expect(page.getByText('Could not remove Entry 1 from this project.')).toBeVisible();
  await expect(remove).toBeVisible();
  // The first try did reach the server, so the second finds nothing left to remove.
  api.keep(0);
  state.down = false;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('Nothing tagged yet')).toBeVisible();
});
