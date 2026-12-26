// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const past = [
  { description: 'Salary', category: 'salary', type: 'income' },
  { description: 'Green market', category: 'food', type: 'expense' },
  { description: 'Market parking', category: 'transport', type: 'expense' },
  { description: 'Salad bar', category: 'eating out', type: 'expense' },
  ...['one', 'two', 'three', 'four', 'five'].map(n => ({ description: `Bus ${n}`, category: 'transport', type: 'expense' })),
];

async function open(page, { descriptions, currency = 'USD', failSave = false, failReload = false }) {
  const calls = { urls: [], added: [], preferences: [] };
  const entries = [...descriptions];
  await page.addInitScript(() => localStorage.setItem('username', 'sam'));
  await page.route(/\/api\//, (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    calls.urls.push(request.url());
    let status = 200;
    if (request.method() === 'POST') {
      calls.added.push(request.postDataJSON());
      entries.push(request.postDataJSON());
    }
    if (request.method() === 'PATCH') {
      calls.preferences.push(request.postDataJSON());
      if (failSave) status = 500;
      else ({ currency } = request.postDataJSON());
    }
    if (failReload && calls.preferences.length && pathname.endsWith('/profile')) status = 500;
    const data = pathname.endsWith('/preferences') ? { currency, numberFormat: 'dot' }
      : pathname.endsWith('/profile') ? { preferences: { currency, numberFormat: 'dot' } }
      : pathname.endsWith('/descriptions') ? { descriptions: entries }
      : pathname.endsWith('/category') ? { categories: ['food', 'gifts'] }
      : { user: { name: 'sam' } };
    return route.fulfill({
      status,
      headers: {
        'access-control-allow-origin': new URL(page.url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET, POST, PATCH',
      },
      json: { status: status === 200 ? 1 : 0, message: status === 200 ? '' : 'Could not save', data },
    });
  });
  await page.goto('/add', { waitUntil: 'networkidle' });
  return calls;
}

const description = (page) => page.getByRole('combobox', { name: 'Description' });
const options = (page) => page.getByRole('option').filter({ visible: true });
const category = (page, name) => page.getByRole('button', { name });
const currencyPrompt = (page) => page.getByLabel('Your currency');

async function pickFood(page) {
  await page.getByRole('button', { name: /Select or create a category/ }).click();
  await page.getByRole('listitem').filter({ hasText: 'Food' }).click();
}

test('choosing a past entry fills the description and category, never the amount', async ({ page }) => {
  const calls = await open(page, { descriptions: past });
  await description(page).pressSequentially('mark');
  await expect(options(page)).toHaveText([/Market parking.*Transport/, /Green market.*Food/]);
  await options(page).first().click();

  await expect(description(page)).toHaveValue('Market parking');
  await expect(category(page, 'Transport')).toBeVisible();
  await expect(page.getByLabel('Amount')).toHaveValue('');
  await expect(options(page)).toHaveCount(0);
  expect(calls.urls.filter(url => /mark/i.test(url))).toEqual([]);
  expect(calls.urls.filter(url => url.endsWith('/descriptions'))).toHaveLength(1);
});

test('another choice replaces a filled category but not one picked by hand', async ({ page }) => {
  await open(page, { descriptions: past });
  await description(page).pressSequentially('green');
  await options(page).click();
  await expect(category(page, 'Food')).toBeVisible();

  await description(page).fill('salad');
  await options(page).click();
  await expect(category(page, 'Eating Out')).toBeVisible();

  await category(page, 'Eating Out').click();
  await page.getByRole('listitem').filter({ hasText: 'Gifts' }).click();
  await description(page).fill('green');
  await expect(options(page)).toHaveText(['Green market']);
  await options(page).click();
  await expect(description(page)).toHaveValue('Green market');
  await expect(category(page, 'Gifts')).toBeVisible();
});

test('only entries of the chosen type are offered', async ({ page }) => {
  await open(page, { descriptions: past });
  await description(page).fill('sal');
  await expect(options(page)).toHaveText([/Salad bar/]);
  await page.getByRole('button', { name: /Income/ }).first().click();
  await description(page).fill('sala');
  await expect(options(page)).toHaveText([/Salary/]);
});

test('works from the keyboard and never blocks saving', async ({ page }) => {
  const calls = await open(page, { descriptions: past });
  await page.getByLabel('Amount').fill('5');
  await description(page).pressSequentially('mark');
  await expect(description(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('2 past entries to choose from')).toBeAttached();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const active = await description(page).getAttribute('aria-activedescendant');
  await expect(page.locator(`[id="${active}"]`)).toHaveText(/Green market/);
  await expect(page.locator(`[id="${active}"]`)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(description(page)).toHaveValue('Green market');
  expect(calls.added).toEqual([]);

  await description(page).fill('mark');
  await expect(options(page)).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(options(page)).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(options(page)).toHaveCount(2);

  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/dashboard/);
  expect(calls.added).toHaveLength(1);
  expect(calls.added[0]).toMatchObject({ description: 'mark', category: 'food', amount: 5 });
});

test('the list stays short of the save button and inside the screen', async ({ page }) => {
  await open(page, { descriptions: past });
  for (const width of [320, 393, 1024]) {
    await page.setViewportSize({ width, height: 720 });
    await description(page).fill('');
    await description(page).fill('bus');
    await expect(options(page)).toHaveCount(4);
    const list = await page.getByRole('listbox').boundingBox();
    const save = await page.getByRole('button', { name: 'Add Transaction', exact: true }).boundingBox();
    expect(list.y + list.height, `list over the save button at ${width}px`).toBeLessThan(save.y);
    expect(list.y + list.height, `list below the screen at ${width}px`).toBeLessThanOrEqual(720);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    for (const option of await options(page).all()) expect((await option.boundingBox()).height).toBeGreaterThanOrEqual(44);
  }
});

test('a new user can correct the currency before the first entry', async ({ page }) => {
  const calls = await open(page, { descriptions: [], currency: 'IDR' });
  await page.getByLabel('Amount').fill('1500');
  await expect(page.getByLabel('Amount')).toHaveValue('1.500');
  await currencyPrompt(page).selectOption('USD');

  await expect(page.getByText('Amount (USD)')).toBeVisible();
  await expect(page.getByLabel('Amount')).toHaveValue('');
  await page.getByLabel('Amount').fill('12.50');
  expect(calls.preferences).toEqual([{ currency: 'USD' }]);

  await description(page).fill('Lunch');
  await pickFood(page);
  await page.getByRole('button', { name: 'Save and add another' }).click();
  await expect(page.getByLabel('Amount')).toHaveValue('');
  expect(calls.added[0]).toMatchObject({ amount: 12.5, currency: 'USD' });
  await expect(currencyPrompt(page)).toHaveCount(0);

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByText('Amount (USD)')).toBeVisible();
  await expect(currencyPrompt(page)).toHaveCount(0);
});

test('a currency that could not be saved goes back and says so', async ({ page }) => {
  await open(page, { descriptions: [], currency: 'IDR', failSave: true });
  await currencyPrompt(page).selectOption('EUR');
  await expect(page.getByText('Could not save')).toBeVisible();
  await expect(currencyPrompt(page)).toHaveValue('IDR');
  await expect(page.getByText('Amount (IDR)')).toBeVisible();
});

test('the form uses the saved currency even when the profile cannot be read again', async ({ page }) => {
  await open(page, { descriptions: [], currency: 'IDR', failReload: true });
  await currencyPrompt(page).selectOption('USD');
  await expect(page.getByText('Amount (USD)')).toBeVisible();
  await expect(currencyPrompt(page)).toHaveValue('USD');
});

test('someone with entries is not asked about currency', async ({ page }) => {
  await open(page, { descriptions: past });
  await description(page).fill('mark');
  await expect(options(page)).toHaveCount(2);
  await expect(currencyPrompt(page)).toHaveCount(0);
});
