// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const RUNWAY = {
  mode: 'payday', status: 'healthy', currentBalance: 8400, cadence: 'monthly', regularIncome: true, nextIncomeDate: '2026-12-31', daysUntilIncome: 4, expectedIncome: 3300,
  discretionaryDaily: 42, billsBeforeIncome: [], billsTotal: 40, safeToSpend: 8192, safeToSpendPerDay: 2048, runwayDays: null, horizonDays: 90,
  projection: { horizonDays: 90, dailyPace: 42, points: [], checkpoints: [], bills: [], income: [], incomeAssumed: true, overdueBills: [] },
};

/** @param {import('@playwright/test').Page} page @param {Record<string, any>} answers @param {string} [currency] */
const serve = async (page, answers, currency = 'USD') => {
  /** @type {any[]} */
  const sent = [];
  /** @type {Record<string, any>} */
  const data = {
    '/transaction': { transactions: [], balance: { amount: 8400 }, monthlyIncome: 0, monthlyExpense: 0, monthlyBudget: 1800, total: 5, page: 1, totalPages: 1 },
    '/profile': { user: { name: 'sam', username: 'sam' }, account: {}, identity: { monthsTracked: 12, avgMonthlyIncome: 3300 }, preferences: { currency, numberFormat: 'dot', timezone: 'UTC', weekStartsOn: 'monday', monthlyBudget: 1800 } },
    '/transaction/runway': RUNWAY,
    '/transaction/ml-insights': { unavailable: true },
    '/transaction/anomalies': { count: 0, anomalies: [] },
    '/transaction/explain': { topCategories: [], rolling: { currentTotal: 0, priorTotal: 0 } },
    '/category/group-summary': { groups: [], total: 0 },
    '/transaction/analytics': { monthStats: { income: 0, expense: 0 }, categories: [], monthly: [], availableYears: [2026] },
    ...answers,
  };
  await page.addInitScript((saved) => { localStorage.setItem('username', 'sam'); localStorage.setItem('currency', saved); }, currency);
  await page.route(/\/api\//, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^.*\/api/, '');
    if (!['GET', 'OPTIONS'].includes(request.method())) sent.push(request.postDataJSON());
    const found = path.startsWith('/transaction/range') ? '/transaction/range' : path;
    return route.fulfill({
      headers: {
        'access-control-allow-origin': new URL(request.frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE',
      },
      json: { status: 1, message: '', data: found in data ? data[found] : {} },
    });
  });
  return sent;
};

test('phone filters stay closed until one is set', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await serve(page, { '/transaction/range': { transactions: [] } });
  await page.goto('/analytics');
  const type = page.getByLabel('Type', { exact: true });
  const toggle = page.getByRole('button', { name: /^Filters/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(type).toBeHidden();
  await toggle.click();
  await type.selectOption('expense');
  await expect(toggle).toHaveText(/1 on/);
  await expect(page).toHaveURL(/[?&]type=expense/);

  await page.reload();
  await expect(type).toBeVisible();
  await toggle.click();
  await expect(type).toBeHidden();
  await expect(page.getByRole('button', { name: 'Remove Type filter' })).toBeVisible();
});

test('the Analytics savings rate counts money put into savings as kept', async ({ page }) => {
  await serve(page, { '/transaction/analytics': {
    monthStats: { income: 1000, expense: 800 }, monthly: [], availableYears: [2026],
    categories: [
      { category: 'rent', total: 600, count: 1, avgMonthly: 600, activeMonths: 1, group: 'essential' },
      { category: 'index fund', total: 200, count: 1, avgMonthly: 200, activeMonths: 1, group: 'savings' },
    ],
  } });
  await page.goto('/analytics');
  await expect(page.getByText('40%', { exact: true })).toBeVisible();
  await expect(page.getByText('of which $200 saved or invested')).toBeVisible();
  await page.goto('/analytics?type=expense');
  await expect(page.getByText('Expense (filtered)')).toBeVisible();
  await expect(page.getByText(/saved or invested/)).toHaveCount(0);
});

test('clearing the only filter keeps the phone panel open for the next one', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await serve(page, { '/transaction/range': { transactions: [] } });
  await page.goto('/analytics?min=5');
  const min = page.getByLabel('Min amount');
  await expect(min).toBeVisible();
  await min.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await expect(page).not.toHaveURL(/min=/);
  await expect(min).toBeFocused();
  await page.keyboard.type('75');
  await expect(min).toHaveValue('75');
  await page.getByRole('button', { name: /^Filters/ }).click();
  await expect(min).toBeHidden();
});

test.describe('in a browser set to American English', () => {
  test.use({ locale: 'en-US', viewport: { width: 390, height: 844 } });

  test('dates still put the day first', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-27T12:00:00'));
    await serve(page, {
      '/transaction/analytics': {
        monthStats: { income: 0, expense: 300 }, monthly: [], availableYears: [2026],
        categories: [{ category: 'travel', total: 300, count: 1, avgMonthly: 300, activeMonths: 1, group: 'discretionary' }],
      },
      '/transaction/range': { transactions: [{ id: 'a', description: 'Train', category: 'travel', type: 'expense', amount: 300, time: '2026-12-20T12:00:00Z', transaction_timezone: 'UTC' }] },
      '/transaction/merchants': { merchants: [{ key: 'train', total: 300, count: 2, share: 100, category: 'travel', lastDate: '2026-12-20', txIds: [] }] },
      '/transaction/runway': { ...RUNWAY, projection: { ...RUNWAY.projection, points: [{ day: 0, date: '2026-12-27', balance: 8400 }, { day: 90, date: '2027-03-27', balance: 9000 }] } },
    });
    await page.goto('/analytics?tab=monthly&year=2026&month=12');
    await expect.soft(page.getByText('last 20 Dec')).toBeVisible();
    await page.getByRole('button', { name: 'travel' }).filter({ visible: true }).first().click();
    await expect.soft(page.getByText(/travel · 20 Dec/i)).toBeVisible();

    await page.goto('/insights');
    await page.locator('#runway .recharts-surface').first().hover({ position: { x: 60, y: 60 } });
    await expect.soft(page.getByText('27 Dec · day 0')).toBeVisible();
  });
});

test('Manage Categories colours a group as the other pages do', async ({ page }) => {
  await serve(page, { '/category': { categories: [{ _id: 'c1', name: 'groceries', type: 'expense', group: 'essential' }] } });
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Manage', exact: true }).click();
  await expect(page.getByText('essential', { exact: true })).toHaveClass(/bg-indigo-100/);
});

test('the yearly average counts months with entries, and its list opens the right month', async ({ page }) => {
  await serve(page, {
    '/transaction/analytics': {
      categories: [{ category: 'travel', total: 900, count: 2, avgMonthly: 300, activeMonths: 2, group: 'discretionary' }],
      monthly: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, income: 0, expense: i < 3 ? 300 : 0 })), availableYears: [2026],
    },
    '/transaction/range': { transactions: [
      { id: 'a', description: 'Train', category: 'travel', type: 'expense', amount: 300, time: '2026-02-10T12:00:00Z', transaction_timezone: 'UTC' },
      { id: 'b', description: 'Hotel', category: 'travel', type: 'expense', amount: 600, time: '2026-03-10T12:00:00Z', transaction_timezone: 'UTC' },
    ] },
  });
  await page.goto('/analytics?tab=yearly&year=2026');
  await expect(page.getByText('Avg monthly expense').locator('../..')).toContainText('$300');
  await page.getByRole('button', { name: 'travel' }).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: /Open in dashboard/ }).click();
  await expect(page).toHaveURL(/month=2026-03/);
});

test('cash flow gives one daily figure, and none to a new user', async ({ page }) => {
  /** @type {Record<string, any>} */
  const ledger = { transactions: [], balance: { amount: 8400 }, monthlyBudget: 1800, total: 5, page: 1, totalPages: 1 };
  await serve(page, { '/transaction': ledger });
  await page.goto('/insights');
  await expect(page.getByText('Left at payday, after bills and everyday spending')).toBeVisible();
  await expect(page.getByText(/\$2,048\/day/)).toHaveCount(0);

  ledger.monthlyBudget = 0;
  await page.reload();
  await expect(page.getByText(/\$2,048\/day/)).toBeVisible();

  ledger.total = 0;
  await page.reload();
  await expect(page.getByText(/add a few entries to see this/)).toBeVisible();
  await expect(page.getByText('On track')).toHaveCount(0);
});

test('a cash flow without a status asks for entries, even when the entry count failed to load', async ({ page }) => {
  await serve(page, { '/transaction': null, '/transaction/runway': { ...RUNWAY, status: null, safeToSpend: 0 } });
  await page.goto('/insights');
  await expect(page.getByText(/add a few entries to see this/)).toBeVisible();
  await expect(page.getByText('On track')).toHaveCount(0);
});

test('the profile shows the habit title, the reason and the next one', async ({ page }, info) => {
  const habit = { key: 'regular_saver', months: 12, monthsAhead: 9, longestRun: 8, hasException: false, hasIncome: true, next: { key: 'steady_saver', need: 10 } };
  await serve(page, { '/profile': { user: { name: 'sam', username: 'sam', email: 'sam@example.com', verified: true }, account: {}, identity: { habit }, preferences: { currency: 'USD', numberFormat: 'dot', timezone: 'UTC', weekStartsOn: 'monday', monthlyBudget: 0 } } });
  await page.goto('/profile');
  await expect(page.getByText('Regular Saver', { exact: true })).toBeVisible();
  await expect(page.getByText('9 of your last 12 months ended with money left.')).toBeVisible();
  await expect(page.getByText('Next: Steady Saver, when 10 of 12 months end with money left and you spend about the same every month.')).toBeVisible();
  await page.screenshot({ path: info.outputPath('habit.png') });
});

test('a dismissed nudge stays away for the month', async ({ page }) => {
  const nudge = (/** @type {string} */ id) => ({ id, type: 'info', icon: '📊', title: `Nudge ${id}`, body: 'Body' });
  await page.clock.setFixedTime(new Date('2026-12-27T12:00:00'));
  const recommendations = [nudge('one'), nudge('two')];
  await serve(page, { '/recommendations': { recommendations } });
  await page.goto('/dashboard');
  await expect(page.getByText('Nudge one')).toBeVisible();
  await page.getByRole('button', { name: 'Hide this until next month' }).click();
  await expect(page.getByText('Nudge two')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Nudge two')).toBeVisible();
  await page.getByRole('button', { name: 'Hide this until next month' }).click();
  await expect(page.getByText(/Nudge/)).toHaveCount(0);
  const top = async () => (await page.getByRole('main').boundingBox())?.y;
  const first = async () => (await page.getByText('Balance', { exact: true }).first().boundingBox())?.y;
  const gap = [await top(), await first()];
  recommendations.length = 0;
  await page.reload();
  await expect.poll(async () => [await top(), await first()]).toEqual(gap);
  recommendations.push(nudge('one'), nudge('two'));

  await page.clock.setFixedTime(new Date('2027-01-20T12:00:00'));
  await page.reload();
  await expect(page.getByText('Nudge one')).toBeVisible();
});

test('the tax tool works in rupiah whatever the app currency is', async ({ page }) => {
  await serve(page, {});
  await page.goto('/recommendation?tool=tax');
  await expect(page.getByRole('heading', { name: 'Indonesian Tax' })).toBeVisible();
  const gross = page.getByLabel(/Monthly gross salary/);
  await gross.pressSequentially('15000000');
  await expect(gross).toHaveValue('15.000.000');
  await page.getByRole('button', { name: 'Estimate Tax' }).click();
  await expect(page.getByText(/Rp\s180\.000\.000/).first()).toBeVisible();
  await expect(page.getByRole('main').getByText(/\$/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Use my average/ })).toHaveCount(0);

  const rupiah = await page.context().newPage();
  await serve(rupiah, {}, 'IDR');
  await rupiah.goto('/recommendation?tool=tax');
  await expect(rupiah.getByRole('button', { name: /Use my average/ })).toBeVisible();
});

test('the afford answer names its cash once the server sends it', async ({ page }) => {
  /** @type {Record<string, any>} */
  const answer = { verdict: 'from_savings', canAfford: 1, desiredSpend: 500, budgetRemaining: 100, actualSpend: 900, projectedTotal: 1700, dailyBurnRate: 40, daysElapsed: 20, daysRemaining: 10, savingsRateWith: 5, savingsRateWithout: 10, knowsBalances: true, cashOnHand: 4200, investments: 0, emergencyFund: 0 };
  await serve(page, { '/transaction/recommendation': answer });
  await page.goto('/recommendation');
  const ask = async () => {
    await page.getByLabel(/Monthly budget/).fill('1800');
    await page.getByLabel(/Amount you want to spend/).fill('500');
    await page.getByRole('button', { name: 'Analyse' }).click();
    await expect(page.getByText('Yes, but it comes out of savings')).toBeVisible();
  };
  await ask();
  await expect(page.getByText(/^Using/)).toHaveCount(0);

  Object.assign(answer, { cashSource: { from: 'networth', amount: 4200, savedAt: '2026-12-27T12:00:00Z' }, liveBalance: 4350.5 });
  await page.reload();
  await ask();
  await expect(page.getByText('Using $4,200 cash from Net Worth, saved 27 Dec. Your balance now is $4,350.50.')).toBeVisible();
});

test('seasonal tips can be switched only when the server knows them', async ({ page }) => {
  const profile = { user: { name: 'sam', username: 'sam' }, account: {}, identity: {}, preferences: { currency: 'USD', numberFormat: 'dot', timezone: 'UTC', weekStartsOn: 'monday', monthlyBudget: 0 } };
  const sent = await serve(page, { '/profile': profile });
  await page.goto('/profile');
  await expect(page.getByLabel('Timezone for emails and connected apps')).toBeVisible();
  await expect(page.getByText('Seasonal spending tips')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect.poll(() => sent.at(-1)).not.toHaveProperty('seasonalTips');

  Object.assign(profile.preferences, { seasonalTips: false });
  await page.reload();
  await page.getByText('Seasonal spending tips').locator('..').getByRole('button', { name: 'On' }).click();
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ seasonalTips: true });
});

test('Preferences says if Finan AI is on and leads to its switch', async ({ page }, info) => {
  const answers = { '/ai/status': { available: true, enabled: false, limit: 10, left: 10 } };
  await serve(page, answers);
  await page.goto('/profile');
  await expect(page.getByText('Finan AI: Off')).toBeVisible();
  await page.getByText('Finan AI: Off').scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('row.png') });
  await page.getByRole('link', { name: 'Change in Settings' }).click();
  await expect(page.getByRole('switch', { name: 'Use Finan AI' })).toBeFocused();
  await expect(page.getByRole('switch', { name: 'Use Finan AI' })).toBeInViewport();

  answers['/ai/status'].available = false;
  await page.goto('/profile');
  await expect(page.getByRole('button', { name: 'Save preferences' })).toBeVisible();
  await expect(page.getByText('Finan AI:')).toHaveCount(0);
});
