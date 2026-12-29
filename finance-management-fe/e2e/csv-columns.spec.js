// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const NO_COLUMNS = {
  date: null, description: null, amount: null, moneyOut: null, moneyIn: null, type: null, category: null, currency: null,
  layout: null, dateOrder: null, years: null, decimal: null, minus: null, blank: null, signCurrency: null, expenseCategory: null, incomeCategory: null,
};
const GUESS = { ...NO_COLUMNS, date: 0, description: 1, amount: 2, layout: 'sign', incomeCategory: 'other income' };
const EMPTY = { ready: 0, failed: 0, rows: [], errors: [], income: { count: 0, totals: {} }, expense: { count: 0, totals: {} } };
const QUESTIONS = [
  { field: 'dateOrder', example: '05/12/2026', options: [{ value: 'dmy', day: '2026-12-05' }, { value: 'mdy', day: '2026-05-12' }] },
  { field: 'minus', example: '-4.50', detail: 'Coffee at the corner', options: [{ value: 'expense', type: 'expense' }, { value: 'income', type: 'income' }] },
];

/** Answers like the server: asks until everything is chosen, then shows the rows. @param {Record<string, any>} columns @param {any[]} extra */
const previewOf = (columns, extra) => {
  const missing = ['date', 'description', 'layout', 'amount', 'dateOrder', 'minus', ...extra.map(({ field }) => field), 'expenseCategory', 'incomeCategory'].filter(field => !columns[field] && columns[field] !== 0);
  const day = columns.dateOrder === 'dmy' ? '2026-12-05' : '2026-05-12';
  const row = (/** @type {number} */ rowNum, /** @type {string} */ type, /** @type {string} */ description, /** @type {number} */ amount) =>
    ({ rowNum, type, day, description, amount, currency: 'usd', category: type === 'expense' ? columns.expenseCategory : columns.incomeCategory });
  const [out, inn] = columns.minus === 'expense' ? ['expense', 'income'] : ['income', 'expense'];
  return {
    names: ['Tanggal', 'Keterangan', 'Mutasi', 'Saldo', 'A column with a rather long name that goes on'],
    sample: [['05/12/2026', 'Coffee at the corner', '-4.50', '1,095.50', ''], ['06/12/2026', 'Pay', '1,200.00', '2,295.50', '']],
    columns, missing, questions: [...QUESTIONS, ...extra], needsCategory: true,
    categories: [{ name: 'food', type: 'expense' }, { name: 'other income', type: 'income' }],
    ...(missing.length ? EMPTY : {
      ready: 12, failed: 1, errors: ['Row 14: invalid date "Total"'], rows: [row(2, out, 'Coffee at the corner', 4.5), row(3, inn, 'Pay', 1200)],
      [out]: { count: 11, totals: { usd: 49.5 } }, [inn]: { count: 1, totals: { usd: 1200 } },
    }),
  };
};

/** @param {import('@playwright/test').Page} page @param {any[]} [extra] more questions */
const serve = async (page, extra = []) => {
  /** @type {any[]} */
  const imports = [];
  await page.addInitScript(() => { localStorage.setItem('username', 'sam'); localStorage.setItem('currency', 'USD'); });
  await page.route(/\/api\//, (route) => {
    const { pathname } = new URL(route.request().url());
    const sent = route.request().postData()?.match(/name="columns"\r\n\r\n(.*)\r\n/)?.[1];
    /** @type {any} */
    let data = { user: { name: 'sam', username: 'sam' }, preferences: { currency: 'USD', numberFormat: 'dot' }, identity: {}, categories: [] };
    if (pathname.endsWith('/import/csv/preview')) data = previewOf(sent ? JSON.parse(sent) : GUESS, extra);
    else if (pathname.endsWith('/import/csv')) {
      imports.push(sent && JSON.parse(sent));
      data = { files: [{ filename: 'bank.csv', total: 13, success: 10, skipped: 2, failed: 1, errors: ['Row 14: invalid date "Total"'] }], totalSuccess: 10, totalSkipped: 2, totalFailed: 1 };
    }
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
  return imports;
};
const csv = (/** @type {string} */ name, /** @type {string} */ text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
const BANK = 'Tanggal;Keterangan;Mutasi;Saldo\n05/12/2026;Coffee at the corner;-4.50;1,095.50';
const KNOWN = 'Description,Amount,Type,Category,Date\nTea,3,expense,food,2026-01-05';
const choose = (/** @type {import('@playwright/test').Page} */ page, /** @type {any[]} */ ...files) => page.locator('input[type=file]').setInputFiles(files);

/** @param {import('@playwright/test').Page} page */
const answer = async (page) => {
  await page.getByRole('group', { name: 'Which day is 05/12/2026?' }).getByLabel('5 Dec 2026').check();
  await page.getByRole('group', { name: '"-4.50" for "Coffee at the corner" is' }).getByLabel('Money out').check();
  await page.getByLabel('Category for money out').selectOption('food');
};

test('asks for the columns of an unknown file, shows the result and sends what was shown', async ({ page }) => {
  const imports = await serve(page);
  await choose(page, csv('bank.csv', BANK));
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('0');
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('2');
  await expect(page.getByRole('status').filter({ hasText: 'Still to choose: date order, plus or minus, category for money out' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeDisabled();

  await answer(page);
  const rows = page.getByRole('list', { name: 'What will be saved' }).getByRole('listitem');
  await expect(rows.first()).toContainText('5 Dec 2026, Food');
  await expect(rows.first()).toContainText('−$4.50');
  await expect(rows.nth(1)).toContainText('+$1,200');
  await expect(page.getByText('1 row cannot be read and will be left out')).toBeVisible();

  await page.getByRole('button', { name: 'Import 12 entries' }).click();
  await expect(page.getByText('10 of 13 rows imported')).toBeVisible();
  await expect(page.locator('[data-toasts]').getByText('10 entries imported')).toBeVisible();
  expect(imports).toEqual([[{ ...GUESS, dateOrder: 'dmy', minus: 'expense', expenseCategory: 'food' }]]);
});

test('a wrong choice turns the amounts around on screen, and a new amount column asks again', async ({ page }) => {
  await serve(page);
  await choose(page, csv('bank.csv', BANK));
  await answer(page);
  const first = page.getByRole('list', { name: 'What will be saved' }).getByRole('listitem').first();
  await expect(first).toContainText('−$4.50');
  await page.getByLabel('Money in', { exact: true }).check();
  await expect(first).toContainText('+$4.50');

  await page.getByLabel('Amount', { exact: true }).selectOption('0');
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Money in', { exact: true })).not.toBeChecked();
  await expect(page.getByRole('status').filter({ hasText: 'Still to choose: date, date order, plus or minus' })).toBeVisible();
});

test('asks for a year from a list, and which currency a sign is', async ({ page }) => {
  const extra = [
    { field: 'years', example: '05/12', options: ['2026', '2025', '2024', '2023', '2022', '2025-2026'].map(value => ({ value })) },
    { field: 'signCurrency', example: '$4.50', options: [{ value: 'usd' }, { value: 'sgd' }] },
  ];
  const imports = await serve(page, extra);
  await choose(page, csv('bank.csv', BANK));
  await answer(page);
  await expect(page.getByRole('status').filter({ hasText: 'Still to choose: year, currency of the amounts' })).toBeVisible();
  await page.getByRole('combobox', { name: 'The dates have no year, such as 05/12. Which year are they from?' }).selectOption({ label: '2025 and 2026' });
  await page.getByRole('group', { name: 'Which currency is $4.50?' }).getByLabel('SGD').check();
  await page.getByRole('button', { name: 'Import 12 entries' }).click();
  await expect(page.getByText('10 of 13 rows imported')).toBeVisible();
  expect(imports[0][0]).toMatchObject({ years: '2025-2026', signCurrency: 'sgd' });
});

test('a file with known names imports with no extra step', async ({ page }) => {
  const imports = await serve(page);
  await choose(page, csv('ours.csv', KNOWN));
  await expect(page.getByText('Preview: first 1 row')).toBeVisible();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('10 of 13 rows imported')).toBeVisible();
  expect(imports).toEqual([undefined]);
});

test('goes through several unknown files one at a time', async ({ page }) => {
  const imports = await serve(page);
  await choose(page, csv('one.csv', BANK), csv('ours.csv', KNOWN), csv('two.csv', BANK));
  await expect(page.getByText('File 1 of 2')).toBeVisible();
  await answer(page);
  await page.getByRole('button', { name: 'Next file' }).click();
  await expect(page.getByRole('heading', { name: 'Choose the columns of two.csv' })).toBeVisible();
  await expect(page.getByLabel('Category for money out')).toHaveValue('');
  await answer(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('10 of 13 rows imported')).toBeVisible();
  const picked = { ...GUESS, dateOrder: 'dmy', minus: 'expense', expenseCategory: 'food' };
  expect(imports).toEqual([[picked, null, picked]]);
});

for (const [name, width, theme] of /** @type {[string, number, string][]} */ ([['phone', 390, 'light'], ['phone', 390, 'dark'], ['small phone', 320, 'light'], ['desktop', 1280, 'light'], ['desktop', 1280, 'dark']])) {
  test(`fits a ${name} in ${theme}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript((value) => localStorage.setItem('theme', value), theme);
    await serve(page);
    await choose(page, csv('a-rather-long-name-of-a-statement-from-the-bank-2026-12.csv', BANK));
    await answer(page);
    const picker = page.getByRole('region', { name: /^Choose the columns/ });
    await expect(picker.getByRole('button', { name: 'Import 12 entries' })).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    const low = await picker.locator('select, button, label:has(input)').evaluateAll(all => all.filter(node => node.getBoundingClientRect().height < 44).length);
    expect(low).toBe(0);
    await picker.screenshot({ path: info.outputPath('picker.png') });
  });
}
