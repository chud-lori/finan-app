// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const TXN = { id: 't1', description: 'Lunch', category: 'food', type: 'expense', amount: 12.5, time: new Date().toISOString(), transaction_timezone: 'UTC' };

/** @param {import('@playwright/test').Page} page @param {Record<string, any>} preferences @param {Record<string, any>} [answers] */
const serve = async (page, preferences, answers = {}) => {
  /** @type {{ method: string, path: string, body: any }[]} */
  const sent = [];
  await page.addInitScript((prefs) => {
    localStorage.setItem('username', 'sam');
    localStorage.setItem('currency', prefs.currency);
    localStorage.setItem('numberFormat', prefs.numberFormat);
  }, preferences);
  await page.route(/\/api\//, (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const body = request.postDataJSON();
    if (request.method() !== 'GET' && request.method() !== 'OPTIONS') sent.push({ method: request.method(), path: pathname, body });
    const found = Object.keys(answers).find(path => pathname.endsWith(path));
    const data = found ? answers[found]
      : pathname.endsWith('/api/networth') && body ? { ...body, netWorth: 0, snapshotMonth: '2026-05' }
        : pathname.endsWith('/api/transaction') ? { transactions: [TXN], balance: { amount: 900 }, monthlyIncome: 0, monthlyExpense: 12.5, monthlyBudget: 1800.5, total: 1, page: 1, totalPages: 1 }
          : pathname.endsWith('/transaction/category') ? { categories: ['food', 'fund'] }
            : pathname.endsWith('/transaction/months') ? { months: ['2026-05'] }
              : pathname.includes('/goal') ? { goals: [{ id: 'g1', description: 'Laptop', price: 1500, savedAmount: 0.7, progress: 0, achieve: 0 }] }
                : { user: { name: 'sam' }, preferences, identity: {}, categories: [], history: [] };
    return route.fulfill({
      headers: {
        'access-control-allow-origin': new URL(request.frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE',
      },
      json: { status: 1, message: '', data },
    });
  });
  return { sent, last: () => sent.at(-1)?.body };
};

/** @param {import('@playwright/test').Locator} field @param {string} text */
const paste = async (field, text) => {
  // Copied from a real field, because only Chromium lets a test write to the clipboard.
  await field.page().evaluate((value) => {
    const source = document.body.appendChild(document.createElement('input'));
    source.id = 'copy-source';
    source.value = value;
    source.select();
  }, text);
  await field.page().keyboard.press('ControlOrMeta+c');
  await field.page().evaluate(() => document.getElementById('copy-source')?.remove());
  await field.selectText();
  await field.press('ControlOrMeta+v');
};

const USD = { currency: 'USD', numberFormat: 'dot', timezone: 'UTC', weekStartsOn: 'monday', monthlyBudget: 1800.5 };

/** The planner lists its tools in a menu on a phone and in a sidebar on a wide screen. @param {import('@playwright/test').Page} page @param {string} name */
const openTool = async (page, name) => {
  const menu = page.getByLabel('Planner tool');
  await expect(page.getByRole('heading', { name: 'Planner' })).toBeVisible();
  if (await menu.isVisible()) await menu.selectOption({ label: name });
  else await page.getByRole('button', { name }).filter({ visible: true }).first().click();
};

test('a goal keeps the cents that were typed', async ({ page }) => {
  const api = await serve(page, USD);
  await page.goto('/recommendation?tool=goal');
  await page.getByPlaceholder('e.g. New laptop, Holiday, Emergency fund').first().fill('Headphones');
  const target = page.getByPlaceholder('Target amount');
  await target.pressSequentially('1899.99');
  await expect(target).toHaveValue('1,899.99');
  await page.getByPlaceholder('Already saved (optional)').fill('12.50');
  await page.getByRole('button', { name: 'Save Goal' }).click();
  await expect.poll(api.last).toMatchObject({ price: 1899.99, savedAmount: 12.5 });
  await expect(target).toHaveValue('');

  await page.getByTitle('Add savings').click();
  await page.getByLabel('Amount to add to Laptop').fill('0.10');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(api.last).toEqual({ savedAmount: 0.8 });
});

test('planner tools read cents, and years and percentages still work', async ({ page }) => {
  const api = await serve(page, USD);
  await page.goto('/recommendation?tool=afford');
  await page.getByRole('button', { name: /Use my saved budget/ }).click();
  await expect(page.getByLabel('Monthly budget (USD)')).toHaveValue('1,800.50');
  await page.getByLabel('Amount you want to spend (USD)').fill('12.50');
  await page.getByRole('button', { name: 'Analyse' }).click();
  await expect.poll(api.last).toEqual({ monthly: 1800.5, spend: 12.5 });

  await openTool(page, 'FIRE Calculator');
  await page.getByLabel(/Annual living expenses/).fill('1200.60');
  await page.getByLabel('Expected return (%/yr)').fill('6.5');
  await page.getByLabel('Withdrawal rate (%)').fill('3.5');
  await page.getByRole('button', { name: 'Calculate FIRE Number' }).click();
  await expect(page.getByText('6.5% / yr')).toBeVisible();
  await expect(page.getByText('$1,200.60', { exact: true })).toBeVisible();

  await openTool(page, 'Debt Payoff');
  await page.getByLabel('Balance').first().fill('250.75');
  await page.getByLabel('Rate (%/yr)').first().fill('18.5');
  await page.getByLabel('Min pay').first().fill('25.50');
  await page.getByRole('button', { name: 'Calculate Payoff' }).click();
  await expect(page.getByText('$250.75 · 18.5% p.a.')).toBeVisible();
  await expect(page.getByText('$25.50/mo')).toBeVisible();
});

test('net worth keeps cents, and pasted amounts mean what they say', async ({ page }) => {
  const api = await serve(page, USD, { '/networth': { assets: [{ label: 'Cash', amount: 4200.55, type: 'cash' }], liabilities: [], netWorth: 4200.55 } });
  await page.goto('/profile');
  await expect(page.getByLabel('Asset 1 amount')).toHaveValue('4,200.55');
  await page.getByRole('button', { name: '+ Add row' }).first().click();
  await page.getByLabel('Asset 2 name').fill('Fund');
  const amount = page.getByLabel('Asset 2 amount');
  for (const [text, shown] of [['12,50', '12.50'], ['1,5', '1.50'], ['1.234.567', '1,234,567'], ['1.500', '1,500'], ['13,75\n', '13.75'], ['Rp 1.234,56', '1,234.56']]) {
    await paste(amount, text);
    await expect(amount).toHaveValue(shown);
  }
  await page.getByRole('button', { name: /record this month/ }).click();
  await expect.poll(() => api.last()?.assets?.map((/** @type {any} */ a) => a.amount)).toEqual([4200.55, 1234.56]);
});

test('the default budget follows the currency and format chosen above it', async ({ page }) => {
  const api = await serve(page, USD, { '/networth': { assets: [{ label: 'Cash', amount: 4200.55, type: 'cash' }], liabilities: [], netWorth: 4200.55 } });
  await page.goto('/profile');
  const budget = page.getByLabel(/Monthly budget/);
  await expect(budget).toHaveValue('1,800.50');
  await page.getByLabel('Currency').selectOption('EUR');
  await expect(budget).toHaveValue('1.800,50');
  await page.getByRole('button', { name: '1,000', exact: true }).click();
  await expect(budget).toHaveValue('1,800.50');
  await budget.fill('1850.75');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect.poll(api.last).toMatchObject({ currency: 'EUR', numberFormat: 'comma', monthlyBudget: 1850.75 });
});

test('the budget card and the edit form keep cents', async ({ page }) => {
  const api = await serve(page, USD);
  await page.goto('/dashboard');
  await page.getByTitle('Edit budget for this month').click();
  const budget = page.getByLabel('Budget for this month');
  await expect(budget).toHaveValue('1,800.50');
  await budget.fill('1850.75');
  await budget.press('Enter');
  await expect.poll(api.last).toEqual({ amount: 1850.75, updateDefault: true });

  await page.getByRole('button', { name: 'Edit Lunch' }).filter({ visible: true }).click();
  const amount = page.getByLabel('Amount', { exact: true }).filter({ visible: true });
  await expect(amount).toHaveValue('12.50');
  await amount.fill('1234.56');
  await expect(amount).toHaveValue('1,234.56');
  await page.getByRole('button', { name: 'Save', exact: true }).filter({ visible: true }).click();
  await expect.poll(api.last).toMatchObject({ amount: 1234.56 });
});

test('rupiah is typed and grouped as before', async ({ page }) => {
  const api = await serve(page, { ...USD, currency: 'IDR', monthlyBudget: 5000000 });
  await page.goto('/recommendation?tool=afford');
  await page.getByRole('button', { name: /Use my saved budget/ }).click();
  await expect(page.getByLabel('Monthly budget (IDR)')).toHaveValue('5.000.000');
  const spend = page.getByLabel('Amount you want to spend (IDR)');
  await expect(spend).toHaveAttribute('inputmode', 'numeric');
  await spend.pressSequentially('12.500');
  await expect(spend).toHaveValue('12.500');
  await spend.press('Backspace');
  await expect(spend).toHaveValue('1.250');
  await paste(spend, 'Rp 1.500.000,00');
  await expect(spend).toHaveValue('1.500.000');
  await spend.clear();
  await spend.pressSequentially('1500000,00');
  await expect(spend).toHaveValue('1.500.000,00');
  await spend.blur();
  await expect(spend).toHaveValue('1.500.000');
  await page.getByRole('button', { name: 'Analyse' }).click();
  await expect.poll(api.last).toEqual({ monthly: 5000000, spend: 1500000 });
});

test('the caret stays where the digits are typed', async ({ page }) => {
  await serve(page, USD);
  await page.goto('/recommendation?tool=goal');
  const target = page.getByPlaceholder('Target amount');
  await target.pressSequentially('1234.50');
  await target.evaluate((/** @type {HTMLInputElement} */ input) => input.setSelectionRange(1, 1));
  await target.pressSequentially('789');
  await expect(target).toHaveValue('1,789,234.50');
  await target.press('Backspace');
  await expect(target).toHaveValue('178,234.50');
  await target.pressSequentially('x6');
  await expect(target).toHaveValue('1,786,234.50');
});

test('a currency without cents sends the whole amount it shows', async ({ page }) => {
  const api = await serve(page, USD);
  await page.goto('/profile');
  const budget = page.getByLabel(/Monthly budget/);
  await expect(budget).toHaveValue('1,800.50');
  await page.getByLabel('Currency').selectOption('IDR');
  await expect(budget).toHaveValue('1.801');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect.poll(api.last).toMatchObject({ currency: 'IDR', monthlyBudget: 1801 });
});

test('a new entry and the balance check read a paste the same way', async ({ page }) => {
  const api = await serve(page, USD);
  await page.goto('/add');
  await paste(page.getByLabel('Amount', { exact: true }), '12,50');
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('12.50');

  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Correct your balance' }).click();
  const actual = page.getByLabel('How much do you have right now?');
  const update = page.getByRole('button', { name: 'Update balance' });
  await expect(update).toBeDisabled();
  await paste(actual, '12,50');
  await expect(actual).toHaveValue('12.50');
  await actual.fill('0');
  await actual.blur();
  await expect(actual).toHaveValue('0');
  await update.click();
  await expect.poll(api.last).toEqual({ amount: 0 });
});

test('a project budget and a group cap keep cents', async ({ page }) => {
  const api = await serve(page, USD, {
    '/projects': { projects: [] },
    '/group-budget': { hasCaps: true, groups: [{ group: 'social', cap: 40.25, spent: 0, pct: 0, over: false }] },
    '/ml-insights': { unavailable: true },
    '/runway': null,
    '/anomalies': { count: 0, anomalies: [] },
    '/explain': { topCategories: [], rolling: { currentTotal: 0, priorTotal: 0 } },
    '/group-summary': { groups: [], total: 0 },
  });
  await page.goto('/projects');
  await page.getByRole('button', { name: 'Start one' }).click();
  await page.getByLabel('Name').fill('Workshop');
  await page.getByLabel('Budget (optional)').pressSequentially('1250.75');
  await expect(page.getByLabel('Budget (optional)')).toHaveValue('1,250.75');

  await page.goto('/insights');
  await page.getByRole('button', { name: 'Edit caps' }).click();
  const cap = page.getByLabel('Monthly cap for Social');
  await expect(cap).toHaveValue('40.25');
  await cap.fill('50.5');
  await cap.press('Enter');
  await expect.poll(api.last).toEqual({ amount: 50.5 });
});

test('an amount that arrives at once without a paste event is read as written', async ({ page }) => {
  await serve(page, USD);
  await page.goto('/recommendation?tool=goal');
  const target = page.getByPlaceholder('Target amount');
  await target.focus();
  await page.keyboard.insertText('12,50');
  await expect(target).toHaveValue('12.50');
  await target.selectText();
  await page.keyboard.insertText('1.234,56');
  await expect(target).toHaveValue('1,234.56');

  await target.clear();
  await target.evaluate((/** @type {HTMLInputElement} */ input) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '13,75');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(target).toHaveValue('13.75');

  await target.clear();
  await target.pressSequentially('1234');
  await target.press('Backspace');
  await expect(target).toHaveValue('123');
});

test('a group cap that was just saved is not undone by opening the caps again', async ({ page }) => {
  const caps = (/** @type {number} */ cap) => ({ hasCaps: true, groups: [{ group: 'social', cap, spent: 0, pct: 0, over: false }] });
  /** @type {Record<string, any>} */
  const answers = {
    '/group-budget': caps(40.25),
    '/ml-insights': { unavailable: true },
    '/runway': null,
    '/anomalies': { count: 0, anomalies: [] },
    '/explain': { topCategories: [], rolling: { currentTotal: 0, priorTotal: 0 } },
    '/group-summary': { groups: [], total: 0 },
  };
  const api = await serve(page, USD, answers);
  await page.goto('/insights');
  await page.getByRole('button', { name: 'Edit caps' }).click();
  const cap = page.getByLabel('Monthly cap for Social');
  await expect(cap).toHaveValue('40.25');

  /** @type {() => void} */
  let refresh = () => {};
  const held = new Promise((resolve) => { refresh = () => resolve(null); });
  await page.route(/\/group-budget(\?|$)/, async (route) => { await held; return route.fallback(); });
  await cap.fill('50.5');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect.poll(api.last).toEqual({ amount: 50.5 });
  await page.getByRole('button', { name: 'Edit caps' }).click();
  await expect(cap).toHaveValue('50.50');

  answers['/group-budget'] = caps(50.5);
  refresh();
  await expect(cap).toBeEnabled();
  await cap.focus();
  await cap.blur();
  await expect(cap).toHaveValue('50.50');
  expect(api.sent.filter(({ path }) => path.includes('/group-budget'))).toHaveLength(1);
});
