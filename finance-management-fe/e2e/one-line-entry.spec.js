// @ts-check
// Every API call is answered here, so this runs without a backend, an account or the AI.
const { test, expect } = require('@playwright/test');

const PAST = [
  { description: 'Client work', category: 'freelance', type: 'income' },
  { description: 'Green market', category: 'food', type: 'expense' },
];
const CATEGORIES = { expense: ['food', 'transport', 'gifts'], income: ['salary', 'freelance'] };

/** @param {import('@playwright/test').Page} page @param {{ currency?: string, category?: (body: any) => any }} [options] */
const open = async (page, { currency = 'USD', category = () => ({ category: null, byAi: false }) } = {}) => {
  /** @type {{ added: any[], asked: any[], urls: string[] }} */
  const calls = { added: [], asked: [], urls: [] };
  await page.clock.setFixedTime(new Date('2026-06-15T12:00:00Z'));
  await page.addInitScript((code) => { localStorage.setItem('username', 'sam'); localStorage.setItem('currency', code); }, currency);
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    calls.urls.push(request.url());
    let status = 200;
    /** @type {any} */
    let data = { user: { name: 'sam' } };
    if (pathname.endsWith('/ai/category')) {
      if (request.method() === 'POST') {
        calls.asked.push(request.postDataJSON());
        data = await category(request.postDataJSON());
        if (!data) status = 500;
      }
    } else if (request.method() === 'POST') calls.added.push(request.postDataJSON());
    else if (pathname.endsWith('/profile')) data = { preferences: { currency, numberFormat: 'dot' } };
    else if (pathname.endsWith('/descriptions')) data = { descriptions: PAST };
    else if (pathname.endsWith('/category')) data = { categories: CATEGORIES[/** @type {'income'} */ (searchParams.get('type'))] };
    return route.fulfill({
      status,
      headers: {
        'access-control-allow-origin': new URL(request.frame().url()).origin, 'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PATCH',
      },
      json: { status: status === 200 ? 1 : 0, message: '', data },
    });
  });
  await page.goto('/add', { waitUntil: 'networkidle' });
  return calls;
};

/** @param {import('@playwright/test').Page} page */
const parts = (page) => ({
  line: page.getByLabel('Type it in one line'),
  amount: page.getByLabel('Amount', { exact: true }),
  description: page.getByRole('combobox', { name: 'Description' }),
  marks: page.getByText('Filled in', { exact: true }),
  save: page.getByRole('button', { name: 'Add Transaction' }),
  category: (/** @type {string} */ name) => page.getByRole('button', { name, exact: true }),
});
/** @param {import('@playwright/test').Page} page @param {string} text */
const type = async (page, text) => {
  await parts(page).line.fill(text);
  await parts(page).line.press('Enter');
};

for (const colorScheme of /** @type {const} */ (['light', 'dark'])) {
  for (const [device, width] of /** @type {const} */ ([['phone', 390], ['desktop', 1280]])) {
    test(`fills the form and saves only with the button, ${device} ${colorScheme}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((theme) => localStorage.setItem('theme', theme), colorScheme);
      const calls = await open(page, { category: () => ({ category: 'food', byAi: false }) });
      const { amount, description, marks, save, category } = parts(page);
      await page.screenshot({ path: info.outputPath('empty.png') });
      await type(page, 'lunch 12.50 yesterday');
      await expect(amount).toHaveValue('12.50');
      await expect(description).toHaveValue('lunch');
      await expect(category('Food')).toBeVisible();
      await expect(page.getByText(/14 Jun 2026/).first()).toBeVisible();
      await expect(marks).toHaveCount(5);
      await expect(page.getByText('Check the form below, then add it.')).toBeVisible();
      await page.screenshot({ path: info.outputPath('filled.png'), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      expect(calls.added).toEqual([]);

      await description.fill('Lunch with Kim');
      await expect(marks).toHaveCount(4);
      await save.click();
      await expect(page.getByText('Transaction added! Redirecting…')).toBeVisible();
      expect(calls.added).toHaveLength(1);
      expect(calls.added[0]).toMatchObject({ description: 'Lunch with Kim', amount: 12.5, type: 'expense', category: 'food', currency: 'USD' });
      expect(calls.added[0].time).toMatch(/^2026-06-14T/);
      expect(calls.asked).toEqual([{ description: 'lunch', type: 'expense' }]);
      expect(calls.urls.join()).not.toMatch(/lunch/i);
    });
  }
}

test('reads Indonesian and rupiah', async ({ page }) => {
  await open(page, { currency: 'IDR' });
  await type(page, 'makan siang 25rb kemarin');
  await expect(parts(page).amount).toHaveValue('25.000');
  await expect(parts(page).description).toHaveValue('makan siang');
  await expect(page.getByText(/14 Jun 2026/).first()).toBeVisible();
});

test('a missing or unclear amount stays empty and gets the cursor', async ({ page }) => {
  await open(page);
  const { amount, description } = parts(page);
  await type(page, 'green market yesterday');
  await expect(page.getByText('No amount found. Type it below.')).toBeVisible();
  await expect(amount).toHaveValue('');
  await expect(amount).toBeFocused();
  await type(page, '2 coffees');
  await expect(page.getByText('Not sure which amount you mean. Type it below.')).toBeVisible();
  await expect(description).toHaveValue('2 coffees');
  // Yesterday came from the line before, so it is gone.
  await expect(page.getByText(/15 Jun 2026/).first()).toBeVisible();
  await amount.fill('8');
  await expect(page.getByText('Check the form below, then add it.')).toBeVisible();
  await type(page, 'rent 900 tomorrow');
  await expect(page.getByText('The date was not used, so choose it below.')).toBeVisible();
  await expect(amount).toHaveValue('900');
});

test('the category comes from the line or an earlier entry without asking the server', async ({ page }) => {
  const calls = await open(page);
  const { category } = parts(page);
  await type(page, 'gifts for Kim 30');
  await expect(category('Gifts')).toBeVisible();
  await type(page, 'green market 30');
  await expect(category('Food')).toBeVisible();
  await type(page, 'client work 500');
  await expect(category('Freelance')).toBeVisible();
  await type(page, 'salary 3000');
  await expect(category('Salary')).toBeVisible();
  expect(calls.asked).toEqual([]);
});

test('a slow or failed lookup never blocks the form or replaces a choice', async ({ page }) => {
  /** @type {(value: any) => void} */
  let answer = () => {};
  const calls = await open(page, { category: ({ description }) => (description === 'broken' ? null : new Promise((done) => { answer = done; })) });
  const { category, amount } = parts(page);
  await type(page, 'wooden blocks 20');
  await expect(page.getByText('Looking for a category…')).toBeVisible();
  await expect(amount).toHaveValue('20');
  await category('Select or create a category…').click();
  await page.getByRole('button', { name: 'Gifts' }).click();
  answer({ category: 'transport', byAi: true });
  await expect(page.getByText('Looking for a category…')).toHaveCount(0);
  await expect(category('Gifts')).toBeVisible();
  await expect(page.getByText('Filled in by AI')).toHaveCount(0);

  await type(page, 'broken 20');
  await expect.poll(() => calls.asked.length).toBe(2);
  await expect(page.getByText('Looking for a category…')).toHaveCount(0);
  await expect(category('Select or create a category…')).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: /./ })).toHaveCount(0);

  await type(page, 'wooden blocks 20');
  await expect.poll(() => calls.asked.length).toBe(3);
  answer({ category: 'gifts', byAi: true });
  await expect(category('Gifts')).toBeVisible();
  await expect(page.getByText('Filled in by AI')).toBeVisible();
});

test('save and add another goes back to an empty line', async ({ page }) => {
  const calls = await open(page);
  const { line, amount, marks } = parts(page);
  await type(page, 'green market 30');
  await page.getByRole('button', { name: 'Save and add another' }).click();
  await expect(line).toBeFocused();
  await expect(line).toHaveValue('');
  await expect(amount).toHaveValue('');
  await expect(marks).toHaveCount(0);
  await type(page, 'green market 12');
  await page.getByRole('button', { name: 'Save and add another' }).click();
  await expect.poll(() => calls.added.map(a => a.amount)).toEqual([30, 12]);
});
