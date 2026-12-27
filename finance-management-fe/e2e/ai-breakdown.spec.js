// @ts-check
// Every API call is answered here, so this runs without a backend, an account or the AI.
const { test, expect } = require('@playwright/test');

const ENTRIES = [['Weekly groceries', 90], ['Pizza delivery', 45.5], ['Iced latte', 12], ['Dinner with friends', 60]]
  .map(([text, total]) => ({ text, key: String(text).toLowerCase(), total, count: 1 }));
const list = (/** @type {any[]} */ entries) => ({ entries, count: entries.length, total: entries.reduce((s, e) => s + e.total, 0) });
const PLAIN = { status: 'idle', total: 207.5, count: 4, groups: [], unsorted: list(ENTRIES), canSort: true, limit: 3, left: 3 };
const SORTED = {
  ...PLAIN, left: 2, canSort: false, unsorted: list([]),
  groups: [{ name: 'Groceries', ...list([ENTRIES[0]]) }, { name: 'Eating out', ...list([ENTRIES[3], ENTRIES[1]]) }, { name: 'Coffee', ...list([ENTRIES[2]]) }],
};
const EXPLAIN = {
  topCategories: [{ category: 'food', total: 207.5, pct: 80, count: 4 }, { category: 'transport', total: 50, pct: 20, count: 2 }],
  summary: 'Food is your biggest category.', totalOutcome: 257.5, rolling: { currentTotal: 257.5, priorTotal: 200, windowDays: 30 },
};

const RUNWAY = {
  mode: 'payday', status: 'healthy', currentBalance: 8400, cadence: 'monthly', regularIncome: true, nextIncomeDate: '2026-12-31', daysUntilIncome: 4, expectedIncome: 3300,
  discretionaryDaily: 42, billsBeforeIncome: [], billsTotal: 40, safeToSpend: 8192, safeToSpendPerDay: 2048, runwayDays: null, horizonDays: 90,
  projection: { horizonDays: 90, dailyPace: 42, points: [], checkpoints: [], bills: [], income: [], incomeAssumed: true, overdueBills: [] },
};

/** @param {import('@playwright/test').Page} page @param {(method: string, path: string, body: any) => any} ai */
const serve = async (page, ai) => {
  /** @type {Record<string, any>} */
  const data = {
    '/transaction': { transactions: [], balance: { amount: 8400 }, monthlyIncome: 0, monthlyExpense: 0, monthlyBudget: 0, total: 5, page: 1, totalPages: 1 },
    '/profile': { user: { name: 'sam', username: 'sam' }, account: {}, identity: {}, preferences: { currency: 'USD', numberFormat: 'dot', timezone: 'UTC', weekStartsOn: 'monday', monthlyBudget: 0 } },
    '/transaction/explain': EXPLAIN,
    '/transaction/runway': RUNWAY,
    '/transaction/ml-insights': { unavailable: true },
    '/transaction/anomalies': { count: 0, anomalies: [] },
    '/category/group-summary': { groups: [], total: 0 },
  };
  await page.addInitScript(() => { localStorage.setItem('username', 'sam'); localStorage.setItem('currency', 'USD'); });
  await page.route(/\/api\//, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^.*\/api/, '');
    const answer = request.method() === 'OPTIONS' ? {} : ai(request.method(), path, request.postDataJSON()) ?? data[path] ?? {};
    return route.fulfill({
      status: answer.httpStatus || 200,
      headers: {
        'access-control-allow-origin': new URL(request.frame().url()).origin, 'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE',
      },
      json: { status: answer.httpStatus ? 0 : 1, message: answer.message || '', data: answer },
    });
  });
};

const status = (/** @type {Record<string, any>} */ over) => ({ available: true, enabled: true, limit: 3, left: 3, ...over });

test('AI is off at first, says what it sends, and turns on in Settings', async ({ page }, info) => {
  let enabled = false;
  /** @type {any[]} */
  const saved = [];
  await serve(page, (method, path, body) => {
    if (path === '/ai/status') return status({ enabled });
    if (method === 'PATCH' && path === '/profile/preferences') { saved.push(body); enabled = body.aiEnabled; }
    return undefined;
  });
  await page.goto('/settings');
  const toggle = page.getByRole('switch', { name: 'See what is inside a category' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText(/the descriptions in it and your group names go to Cloudflare/)).toBeVisible();
  await toggle.click();
  await expect(page.getByText('AI is on. Try it in Insights.')).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText(/press See inside on a category/).getByRole('link', { name: 'Insights' })).toHaveAttribute('href', '/insights');
  await page.screenshot({ path: info.outputPath('settings.png') });
  await toggle.click();
  await expect(page.getByText('AI is off. Saved groups are removed.')).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(saved).toEqual([{ aiEnabled: true }, { aiEnabled: false }]);
});

test('nothing about AI shows on a server without it', async ({ page }) => {
  await serve(page, (_m, path) => (path === '/ai/status' ? status({ available: false, enabled: false }) : undefined));
  await page.goto('/settings');
  await expect(page.getByText('Danger Zone')).toBeVisible();
  await expect(page.getByText('AI features')).toHaveCount(0);
  await page.goto('/insights');
  await expect(page.getByText('Food is your biggest category.')).toBeVisible();
  await expect(page.getByRole('button', { name: /See inside/ })).toHaveCount(0);
  await expect(page.getByText(/Turn on AI/)).toHaveCount(0);
});

test('Insights points to Settings while AI is off', async ({ page }) => {
  await serve(page, (_m, path) => (path === '/ai/status' ? status({ enabled: false }) : undefined));
  await page.goto('/insights');
  await expect(page.getByRole('link', { name: 'Turn on AI in Settings' })).toHaveAttribute('href', '/settings');
  await expect(page.getByRole('button', { name: /See inside/ })).toHaveCount(0);
});

test('a category is sorted in the background, and an entry can be moved', async ({ page }, info) => {
  /** @type {any} */
  let current = PLAIN;
  let polls = 0;
  /** @type {any[]} */
  const calls = [];
  await serve(page, (method, path, body) => {
    if (path === '/ai/status') return status({});
    if (path !== '/ai/breakdown') return undefined;
    if (method !== 'GET') calls.push([method, body]);
    if (method === 'POST') current = { ...PLAIN, status: 'pending', left: 2 };
    else if (method === 'PATCH') current = { ...SORTED, groups: [{ name: 'Treats', ...list([ENTRIES[2]]) }, ...SORTED.groups.slice(0, 2)] };
    else if (current.status === 'pending' && (polls += 1) === 2) current = SORTED;
    return current;
  });
  await page.goto('/insights');
  await page.getByRole('button', { name: 'See inside Food' }).click();
  const dialog = page.getByRole('dialog', { name: 'Inside Food' });
  await expect(dialog.getByText('Pizza delivery')).toBeVisible();
  await expect(dialog.getByText('Uses AI. 3 of 3 left today.')).toBeVisible();
  // Opening the window alone must not use a request.
  expect(calls).toHaveLength(0);
  await page.screenshot({ path: info.outputPath('before.png') });
  await expect(async () => { await dialog.getByRole('button', { name: 'Sort into groups' }).click({ timeout: 500 }); expect(calls).toHaveLength(1); }).toPass();
  await expect(dialog.getByRole('status').filter({ hasText: 'Sorting your entries' })).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('sorting.png') });

  await expect(dialog.locator('summary', { hasText: 'Groceries' })).toBeVisible({ timeout: 8000 });
  await expect(dialog.getByText('$105.50')).toBeVisible();
  await dialog.locator('summary', { hasText: 'Coffee' }).click();
  await page.screenshot({ path: info.outputPath('sorted.png') });
  await expect(dialog.getByRole('status').filter({ hasText: 'Your entries are sorted' })).toHaveCount(1);
  // Choosing alone must not save.
  await dialog.getByLabel('Group for Iced latte').selectOption('Groceries');
  await expect(dialog.getByRole('button', { name: 'Move Iced latte to Groceries' })).toBeVisible();
  expect(calls).toHaveLength(1);
  await dialog.getByLabel('Group for Iced latte').selectOption({ label: 'New group…' });
  await dialog.getByLabel('New group for Iced latte').fill('Treats');
  await dialog.getByRole('button', { name: 'Move' }).click();
  await expect(dialog.locator('summary', { hasText: 'Treats' })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Inside Food' })).toBeFocused();
  expect(calls[0][1]).toMatchObject({ category: 'food', month: expect.stringMatching(/^\d{4}-\d{2}$/) });
  expect(calls[1]).toEqual(['PATCH', expect.objectContaining({ key: 'iced latte', group: 'Treats' })]);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
});

test('a failed run and a used-up limit are said plainly', async ({ page }) => {
  let left = 1;
  await serve(page, (method, path) => {
    if (path === '/ai/status') return status({});
    if (path !== '/ai/breakdown') return undefined;
    if (method === 'POST') { left = 0; return { httpStatus: 429, message: "You have used all of today's AI requests. They come back tomorrow." }; }
    return { ...PLAIN, status: 'failed', left };
  });
  await page.goto('/insights');
  await page.getByRole('button', { name: 'See inside Food' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/did not answer in time/)).toBeVisible();
  await expect(async () => { await dialog.getByRole('button', { name: 'Sort into groups' }).click({ timeout: 500 }); expect(left).toBe(0); }).toPass();
  await expect(dialog.getByText(/used all of today's AI requests/)).toBeVisible();
});
