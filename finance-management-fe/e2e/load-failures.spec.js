// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const PREFS = { currency: 'USD', numberFormat: 'dot', timezone: 'Europe/Paris', weekStartsOn: 'sunday', monthlyBudget: 1800, monthlyEmailReport: true };
const TXN = { id: 't1', description: 'Fund top-up', category: 'food', type: 'expense', amount: 125, time: new Date().toISOString(), transaction_timezone: 'UTC' };

/** @type {Record<string, any>} */
const DATA = {
  '/profile': { user: { name: 'sam', username: 'sam', email: 'sam@example.com' }, preferences: PREFS, identity: { monthsTracked: 3, avgMonthlyIncome: 4000, avgMonthlyExpense: 2500, avgSavingsRate: 37 }, account: {} },
  '/networth': { assets: [{ label: 'Checking', amount: 4200, type: 'cash' }], liabilities: [], netWorth: 4200 },
  '/networth/history': { history: [] },
  '/transaction/active-months': { months: ['2026-05'] },
  '/transaction/category': { categories: ['food', 'fund'] },
  '/transaction/analytics': { monthStats: { income: 4000, expense: 2500 }, categories: [{ category: 'food', total: 2500, count: 3 }], monthly: [], availableYears: [2026] },
  '/transaction/explain': { topCategories: [], rolling: { currentTotal: 0, priorTotal: 0 } },
  '/transaction/runway': null,
  '/transaction/anomalies': { count: 0, anomalies: [] },
  '/transaction/ml-insights': { unavailable: true },
  '/category/group-summary': { groups: [], total: 0 },
  '/auth/sessions': { sessions: [{ id: 's1', isCurrent: true, lastSeen: new Date().toISOString(), device: { name: 'Work laptop', os: 'macOS' } }] },
};

/** `state.down` decides which paths fail, and can change while the page is open.
 * @param {import('@playwright/test').Page} page @param {{ down: RegExp | null, txn?: any, expense?: number, answers?: Record<string, any> }} state */
const serve = async (page, state) => {
  /** @type {{ path: string, body: any }[]} */
  const sent = [];
  await page.addInitScript(() => { localStorage.setItem('username', 'sam'); localStorage.setItem('currency', 'USD'); });
  await page.route(/\/api\//, (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const path = pathname.replace(/^.*\/api/, '');
    if (!['GET', 'OPTIONS'].includes(request.method())) sent.push({ path, body: request.postDataJSON() });
    if (request.method() === 'PATCH' && path.startsWith('/transaction/')) {
      Object.assign(state.txn, request.postDataJSON());
      state.expense = 0;
    }
    const fails = !path.startsWith('/auth/check') && state.down?.test(path);
    const data = path === '/transaction'
      ? { transactions: state.txn ? [state.txn] : [], balance: { amount: 900 }, monthlyIncome: 4000, monthlyExpense: state.expense ?? 0, monthlyBudget: 1800, total: state.txn ? 1 : 0, page: 1, totalPages: 1 }
      : path in (state.answers ?? {}) ? state.answers[path] : path in DATA ? DATA[path] : path.startsWith('/transaction/range') ? { transactions: [] } : {};
    return route.fulfill({
      status: fails ? 500 : 200,
      headers: {
        'access-control-allow-origin': new URL(request.frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE',
      },
      json: fails ? { status: 0, message: 'Internal server error' } : { status: 1, message: '', data },
    });
  });
  return sent;
};

const EVERYTHING = /./;

test('the dashboard says it could not load, then recovers', async ({ page }) => {
  /** @type {any} */
  const state = { down: EVERYTHING, txn: { ...TXN } };
  await serve(page, state);
  await page.goto('/dashboard');
  await expect(page.getByText('Could not load your data.')).toBeVisible();
  await expect(page.getByText('Welcome to Finan App!')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('$0');

  state.down = null;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('Fund top-up').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('$900', { exact: true })).toBeVisible();
});

test('an empty month is not called a new account when the months did not load', async ({ page }) => {
  /** @type {any} */
  const state = { down: /active-months/ };
  await serve(page, state);
  await page.goto('/dashboard');
  await expect(page.getByText('No transactions for this month')).toBeVisible();
  await expect(page.getByText('Welcome to Finan App!')).toHaveCount(0);
  const failed = page.getByRole('alert').filter({ hasText: 'Could not load your past months.' });
  await expect(failed).toBeVisible();

  state.down = null;
  await failed.getByRole('button', { name: 'Retry' }).click();
  await expect(failed).toHaveCount(0);
});

test('analytics says it could not load, then recovers', async ({ page }) => {
  /** @type {any} */
  const state = { down: EVERYTHING };
  await serve(page, state);
  await page.goto('/analytics');
  await expect(page.getByText('Could not load your data.')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('$0');
  await expect(page.getByText('No income or spending recorded')).toHaveCount(0);

  state.down = null;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('$4,000', { exact: true }).first()).toBeVisible();
});

test('a filter that could not load is not an empty result', async ({ page }) => {
  /** @type {any} */
  const state = { down: /range/ };
  await serve(page, state);
  await page.goto('/analytics?type=expense');
  await expect(page.getByText('Could not load your data.')).toBeVisible();
  await expect(page.getByText(/No transactions match/)).toHaveCount(0);

  state.down = null;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText(/No transactions match/)).toBeVisible();
});

test('insights says what could not load, then recovers', async ({ page }) => {
  /** @type {any} */
  const state = { down: EVERYTHING };
  await serve(page, state);
  await page.goto('/insights');
  await expect(page.getByText('Could not load all of your insights.')).toBeVisible();
  await expect(page.getByText('Could not load this section.')).toHaveCount(3);
  await expect(page.getByText(/No spending data/)).toHaveCount(0);

  state.down = null;
  await page.getByRole('button', { name: 'Retry' }).first().click();
  await expect(page.getByText(/No spending data/).first()).toBeVisible();
  await expect(page.getByText(/Could not load/)).toHaveCount(0);
});

test('settings does not claim there are no sessions', async ({ page }) => {
  /** @type {any} */
  const state = { down: EVERYTHING };
  await serve(page, state);
  await page.goto('/settings');
  const sessions = page.getByRole('alert').filter({ hasText: 'Could not load your sessions.' });
  await expect(sessions).toBeVisible();
  await expect(page.getByText('No active sessions found.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();

  state.down = null;
  await sessions.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('Work laptop')).toBeVisible();
});

test('preferences cannot be saved until they have loaded', async ({ page }) => {
  /** @type {any} */
  const state = { down: EVERYTHING };
  const sent = await serve(page, state);
  await page.goto('/profile');
  const failed = page.getByRole('alert').filter({ hasText: 'Could not load your preferences.' });
  await expect(failed).toBeVisible();
  await expect(page.getByText('Add some transactions to see your financial identity.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save preferences' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /record this month/ })).toHaveCount(0);
  await expect(page.getByTitle('Edit name & username')).toHaveCount(0);

  state.down = null;
  await failed.getByRole('button', { name: 'Retry' }).click();
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect.poll(() => sent.at(-1)?.body).toEqual(PREFS);
});

test('moving an entry to a savings category updates the budget card', async ({ page }) => {
  await serve(page, { down: null, txn: { ...TXN }, expense: 125 });
  await page.goto('/dashboard');
  await expect(page.getByText('$1,675 remaining')).toBeVisible();
  await page.locator('button:has(path[d^="M15.232 5.232"])').filter({ visible: true }).last().click();
  await page.getByRole('combobox').filter({ visible: true }).selectOption('fund');
  await page.getByRole('button', { name: 'Save', exact: true }).filter({ visible: true }).click();
  await expect(page.getByText('$1,800 remaining')).toBeVisible();
});

test('a goal list that did not load is not an empty one', async ({ page }) => {
  /** @type {any} */
  const state = { down: /goal/ };
  await serve(page, state);
  await page.goto('/recommendation?tool=goal');
  await expect(page.getByText('Could not load your goals.')).toBeVisible();
  await expect(page.getByText(/No goals yet/)).toHaveCount(0);

  state.down = null;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText(/No goals yet/)).toBeVisible();
});

test('the emergency fund is offered as a goal only once the goals are known', async ({ page }) => {
  /** @type {any} */
  const state = { down: /goal/ };
  const sent = await serve(page, state);
  await page.goto('/recommendation?tool=emergency');
  await expect(page.getByText('Could not load your goals.')).toBeVisible();
  await page.getByLabel(/Monthly essential expenses/).fill('1000');
  await page.getByRole('button', { name: 'Check My Fund' }).click();
  await expect(page.getByText('3-Month Fund')).toBeVisible();
  const track = page.getByRole('button', { name: /Track this as a goal/ });
  await expect(track).toHaveCount(0);

  state.down = null;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(track).toHaveCount(2);

  // The goal is saved but the list does not come back, so a second one must not be offered.
  state.down = /goal\/goals/;
  await track.first().click();
  await expect.poll(() => sent.at(-1)?.path).toMatch(/goal\/add/);
  await expect(page.getByText('Could not load your goals.')).toBeVisible();
  await expect(track).toHaveCount(0);
});

for (const path of ['group-summary', 'analytics']) {
  test(`the budget rule does not blame missing data when ${path} fails`, async ({ page }) => {
    /** @type {any} */
    const state = { down: new RegExp(path) };
    await serve(page, state);
    await page.goto('/recommendation?tool=rule');
    await expect(page.getByText('Could not load your split.')).toBeVisible();
    await expect(page.getByText(/Not enough data/)).toHaveCount(0);
    await expect(page.getByText(/Your actual split/)).toHaveCount(0);

    state.down = null;
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByText(/Your actual split/)).toBeVisible();
  });
}

test('the add page does not show zeros for entries that did not load', async ({ page }) => {
  /** @type {any} */
  const state = { down: /\/transaction$/ };
  await serve(page, state);
  await page.goto('/add');
  await expect(page.getByText('Could not load your recent transactions.')).toBeVisible();
  await expect(page.getByText('No transactions this month')).toHaveCount(0);
  await expect(page.getByText('$0', { exact: true })).toHaveCount(0);

  state.down = null;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('No transactions this month')).toBeVisible();
});

test('a net worth trend that did not load is not a missing one', async ({ page }) => {
  /** @type {any} */
  const state = { down: /networth\/history/ };
  await serve(page, state);
  await page.goto('/profile');
  const failed = page.getByRole('alert').filter({ hasText: 'Could not load your net worth trend.' });
  await expect(failed).toBeVisible();
  await expect(page.getByText(/Save your holdings to start the trend/)).toHaveCount(0);

  state.down = null;
  await failed.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText(/Save your holdings to start the trend/)).toBeVisible();
});

const RETRIES = [
  { name: 'a windfall check', path: '/recommendation?tool=windfall', down: /recommendations\/windfall/, failed: 'Could not load your windfall.', empty: /No recent windfall detected/ },
  { name: 'a zakat estimate', path: '/recommendation?tool=zakat', down: /recommendations\/zakat/, failed: 'Could not load your zakat estimate.', empty: /No Net Worth holdings saved yet/ },
  { name: 'the project list', path: '/projects', down: /\/projects/, failed: 'Could not load your projects.', empty: /No projects yet/ },
  { name: 'the planner profile', path: '/recommendation?tool=rule', down: /\/profile$/, failed: 'Could not load your split.', empty: /Not enough data/, answers: { '/transaction/analytics': { monthStats: { income: 0, expense: 0 } } }, loaded: /Your actual split/ },
];
for (const { name, path, down, failed, empty, answers, loaded = empty } of RETRIES) {
  test(`${name} that did not load offers a retry, not an empty answer`, async ({ page }) => {
    /** @type {any} */
    const state = { down, answers };
    await serve(page, state);
    await page.goto(path);
    await expect(page.getByText(failed)).toBeVisible();
    await expect(page.getByText(empty)).toHaveCount(0);
    await expect(page.getByText('Internal server error')).toHaveCount(0);

    state.down = null;
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByText(loaded).first()).toBeVisible();
    await expect(page.getByText(failed)).toHaveCount(0);
  });
}

test('categories that did not load are not missing ones', async ({ page }) => {
  /** @type {any} */
  const state = { down: /\/transaction\/category/ };
  await serve(page, state);
  await page.goto('/add');
  await page.getByRole('button', { name: /Select or create a category/ }).click();
  await expect(page.getByText('Could not load your categories.')).toBeVisible();
  await expect(page.getByText(/No categories yet/)).toHaveCount(0);

  state.down = null;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Food' })).toBeVisible();
  await expect(page.getByText('Could not load your categories.')).toHaveCount(0);
});
