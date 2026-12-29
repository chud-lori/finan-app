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
  /** @type {{ added: any[], asked: any[], urls: string[], hold: Promise<void> | null }} */
  const calls = { added: [], asked: [], urls: [], hold: null };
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
    } else if (request.method() === 'POST') {
      calls.added.push(request.postDataJSON());
      await calls.hold;
    }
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
const says = (/** @type {import('@playwright/test').Page} */ page) => page.getByText(/^(Money (in|out)|Not clear if money)/);
/** @param {import('@playwright/test').Page} page @param {string} text */
const type = async (page, text) => {
  await parts(page).line.fill(text);
  await parts(page).line.press('Enter');
};

for (const colorScheme of /** @type {const} */ (['light', 'dark'])) {
  for (const [device, width] of /** @type {const} */ ([['small phone', 320], ['phone', 390], ['desktop', 1280]])) {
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
      await expect(says(page)).toHaveText('Money out, $12.50, Sun 14 Jun 2026. Check it, then add it.');
      await page.screenshot({ path: info.outputPath('filled.png'), fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      expect(calls.added).toEqual([]);

      await type(page, 'sold bike last week');
      await expect(says(page)).toHaveText('Not clear if money in or out (set to out), Mon 15 Jun 2026. No amount found, type it below. Date not clear, choose it below.');
      await page.screenshot({ path: info.outputPath('unclear.png') });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      await type(page, 'lunch 12.50 yesterday');
      await expect(category('Food')).toBeVisible();

      await description.fill('Lunch with Kim');
      await expect(marks).toHaveCount(4);
      await save.click();
      await expect(page.getByText('Transaction added! Redirecting…')).toBeVisible();
      expect(calls.added).toHaveLength(1);
      expect(calls.added[0]).toMatchObject({ description: 'Lunch with Kim', amount: 12.5, type: 'expense', category: 'food', currency: 'USD' });
      expect(calls.added[0].time).toMatch(/^2026-06-14T/);
      expect(calls.asked[0]).toEqual({ description: 'lunch', type: 'expense' });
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

test('sets the time that is in the line', async ({ page }) => {
  await open(page, { currency: 'IDR' });
  await type(page, 'belanja sabun, sampo, dll tadi malam 20:17 sebesar 99500');
  await expect(says(page)).toHaveText(/^Money out, .*99\.500, Sun 14 Jun 2026, 20:17\. Check it/);
  await expect(parts(page).description).toHaveValue('belanja sabun, sampo, dll');
  await expect(page.getByRole('button', { name: /14 Jun 2026, 20:17$/ })).toBeVisible();
});

test('what the line does not say clearly stays empty and is named', async ({ page }) => {
  await open(page);
  const { amount, description, marks } = parts(page);
  await type(page, 'green market yesterday');
  await expect(says(page)).toHaveText('Money out, Sun 14 Jun 2026. No amount found, type it below.');
  await expect(amount).toHaveValue('');
  await expect(amount).toBeFocused();
  await type(page, '2 coffees 8');
  await expect(says(page)).toHaveText('Money out, Mon 15 Jun 2026. Amount not clear, type it below.');
  await expect(description).toHaveValue('2 coffees 8');
  // Yesterday came from the line before, so it is gone.
  await expect(page.getByText(/15 Jun 2026/).first()).toBeVisible();
  await amount.fill('8');
  await expect(says(page)).toHaveText('Money out, $8, Mon 15 Jun 2026. Check it, then add it.');
  await expect(says(page)).toHaveAttribute('aria-live', 'off');
  await amount.fill('');
  await type(page, 'ruby tuesday 40');
  await expect(says(page)).toHaveText('Money out, $40, Mon 15 Jun 2026. Date not clear, choose it below.');
  await expect(says(page)).toHaveAttribute('aria-live', 'polite');
  await expect(amount).toHaveValue('40');
  await type(page, 'lunch 12 6/4');
  await expect(says(page)).toHaveText('Money out, $12, Mon 6 Apr 2026. Check it, then add it.');
  await type(page, 'sold bike 200');
  await expect(says(page)).toHaveText('Not clear if money in or out (set to out), $200, Mon 15 Jun 2026. Check it, then add it.');
  await expect(marks).toHaveCount(2);
});

test('a second line replaces the first, and never what the user entered', async ({ page }) => {
  // Tall enough to show the date field: scrolling closes the calendar.
  await page.setViewportSize({ width: 800, height: 1400 });
  const calls = await open(page, { category: () => ({ category: 'food', byAi: false }) });
  const { amount, description, category } = parts(page);
  await type(page, 'lunch 12');
  await expect(category('Food')).toBeVisible();
  await type(page, 'dinner 20');
  await expect(amount).toHaveValue('20');
  await expect(description).toHaveValue('dinner');

  await amount.fill('25');
  await description.fill('Dinner with Kim');
  await category('Food').click();
  await page.getByRole('button', { name: 'Gifts' }).click();
  await type(page, 'salary 3000 yesterday');
  await expect(says(page)).toHaveText('Money out, $25, Sun 14 Jun 2026. Kept your type, amount, description. Kept your category: Gifts. Check it, then add it.');
  await expect(amount).toHaveValue('25');
  await expect(description).toHaveValue('Dinner with Kim');
  await expect(category('Gifts')).toBeVisible();
  await expect(page.getByText(/14 Jun 2026/).first()).toBeVisible();

  await page.getByRole('button', { name: /\d{4}, \d{2}:\d{2}$/ }).click();
  await page.getByRole('gridcell').getByRole('button', { name: /June 10th/ }).click();
  await type(page, 'dinner 20 yesterday');
  await expect(says(page)).toContainText('Money out, $25, Wed 10 Jun 2026. Kept your amount, description, date. Kept your category: Gifts.');
  await expect(page.getByText(/10 Jun 2026/).first()).toBeVisible();
  expect(calls.asked).toHaveLength(2);
});

test('the category of an earlier entry is used without asking the server', async ({ page }) => {
  const calls = await open(page);
  const { category } = parts(page);
  await type(page, 'green market 30');
  await expect(category('Food')).toBeVisible();
  await type(page, 'client work 500');
  await expect(category('Freelance')).toBeVisible();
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
  await expect(page.getByText('Filled in by Finan AI')).toHaveCount(0);

  await page.getByRole('button', { name: 'Clear category' }).click();
  await type(page, 'broken 20');
  await expect.poll(() => calls.asked.length).toBe(2);
  await expect(page.getByText('Looking for a category…')).toHaveCount(0);
  await expect(category('Select or create a category…')).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: /./ })).toHaveCount(0);

  await type(page, 'wooden blocks 20');
  await expect.poll(() => calls.asked.length).toBe(3);
  answer({ category: 'gifts', byAi: true });
  await expect(category('Gifts')).toBeVisible();
  await expect(page.getByText('Filled in by Finan AI')).toBeVisible();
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

test('a late category does not land on a new description', async ({ page }) => {
  /** @type {(value: any) => void} */
  let answer = () => {};
  const calls = await open(page, { category: () => new Promise((done) => { answer = done; }) });
  await type(page, 'wooden blocks 20');
  await expect.poll(() => calls.asked.length).toBe(1);
  await parts(page).description.fill('Train ticket');
  answer({ category: 'gifts', byAi: true });
  await expect(page.getByText('Looking for a category…')).toHaveCount(0);
  await expect(parts(page).category('Select or create a category…')).toBeVisible();
});

test('a line typed while the last entry is saving is kept', async ({ page }) => {
  const calls = await open(page);
  const { line, amount, description } = parts(page);
  /** @type {() => void} */
  let release = () => {};
  calls.hold = new Promise((done) => { release = () => done(); });
  await type(page, 'green market 30');
  await page.getByRole('button', { name: 'Save and add another' }).click();
  await expect.poll(() => calls.added.length).toBe(1);
  await type(page, 'green market 12');
  release();
  await expect(page.getByText('Transaction added')).toBeVisible();
  await expect(line).toHaveValue('green market 12');
  await expect(amount).toHaveValue('');
  await expect(description).toHaveValue('');
  await line.press('Enter');
  await expect(amount).toHaveValue('12');
});
