// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const nudge = (id, cta) => ({ id, type: 'tip', icon: '', title: id, body: '', cta: { label: `Open ${id}`, ...cta } });

/** @param {import('@playwright/test').Page} page @param {any[]} recommendations */
const serve = async (page, recommendations) => {
  /** @type {{ url: string, body: any }[]} */
  const calls = [];
  await page.addInitScript(() => localStorage.setItem('username', 'sam'));
  await page.route(/\/api\//, (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    calls.push({ url: request.url(), body: request.postDataJSON() });
    const data = pathname.endsWith('/api/recommendations') ? { recommendations }
      : pathname.endsWith('/transaction/recommendation') ? { verdict: 'fits_budget', canAfford: 1, actualSpend: 200, projectedTotal: 400, budgetRemaining: 1600, dailyBurnRate: 10, daysRemaining: 15, daysElapsed: 15, daysInMonth: 30, velocityStatus: 'good', cashOnHand: 0, investments: 0, emergencyFund: 0 }
        : pathname.endsWith('/api/transaction') ? { transactions: [], balance: { amount: 900 }, total: 0, page: 1, totalPages: 1 }
          : pathname.includes('/goal') ? { goals: [{ id: 'g1', description: 'Laptop', price: 1500, savedAmount: 100, achieve: 0 }] }
            : /\/(auth\/check|profile)$/.test(pathname) ? { user: { name: 'sam' }, preferences: { currency: 'USD', numberFormat: 'dot' } }
              : null;
    return route.fulfill({
      status: data ? 200 : 404,
      headers: {
        'access-control-allow-origin': new URL(request.frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET,POST,OPTIONS',
      },
      json: { status: 1, message: '', data },
    });
  });
  return calls;
};

/** The planner lists its tools in a menu on a phone and in a sidebar on a wide screen. @param {import('@playwright/test').Page} page @param {string} name */
const openTool = async (page, name) => {
  const menu = page.getByLabel('Planner tool');
  await expect(page.getByRole('heading', { name: 'Planner' })).toBeVisible();
  if (await menu.isVisible()) await menu.selectOption({ label: name });
  else await page.getByRole('button', { name }).filter({ visible: true }).first().click();
};

test('the emergency fund tip fills the tool without amounts in the address', async ({ page }) => {
  await serve(page, [nudge('emergency_fund', { href: '/recommendation?tool=emergency', prefill: { monthly: 2345, saved: 678 } })]);
  await page.goto('/dashboard');
  await page.getByRole('link', { name: 'Open emergency_fund' }).click();

  await expect(page).toHaveURL(/\/recommendation\?tool=emergency$/);
  const values = () => page.locator('main input').evaluateAll(els => els.map(el => /** @type {HTMLInputElement} */ (el).value.replace(/\D/g, '')));
  await expect.poll(values).toEqual(expect.arrayContaining(['2345', '678']));

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Emergency Fund' }).first()).toBeVisible();
  expect(await values()).not.toContain('2345');
});

test('opening a tip in a new tab leaves nothing behind in this one', async ({ page, context }) => {
  await serve(page, [nudge('emergency_fund', { href: '/recommendation?tool=emergency', prefill: { monthly: 2345, saved: 678 } })]);
  await page.goto('/dashboard');
  const opened = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Open emergency_fund' }).click({ modifiers: ['ControlOrMeta'] });
  await (await opened).close();

  await page.getByRole('link', { name: /Plan/ }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/recommendation/);
  await openTool(page, 'Emergency Fund');
  await expect(page.getByRole('heading', { name: 'Emergency Fund' }).first()).toBeVisible();
  expect(await page.locator('main input').evaluateAll(els => els.map(el => /** @type {HTMLInputElement} */ (el).value).join())).not.toMatch(/2.?345/);
});

test('the set-aside tip fills the goal form', async ({ page }) => {
  await serve(page, [nudge('seasonal_lookahead', { href: '/recommendation?tool=goal', prefill: { name: 'March 2027 set-aside', target: 450 } })]);
  await page.goto('/dashboard');
  await page.getByRole('link', { name: 'Open seasonal_lookahead' }).click();

  await expect(page).toHaveURL(/tool=goal$/);
  await expect(page.getByPlaceholder('e.g. New laptop, Holiday, Emergency fund').first()).toHaveValue('March 2027 set-aside');
  await expect(page.getByPlaceholder('Target amount')).toHaveValue('450');
});

test('the surplus tip still offers the surplus', async ({ page }) => {
  await serve(page, [nudge('surplus_sweep', { href: '/recommendation?tool=goal&sweep=2026-05', prefill: { amount: 321 } })]);
  await page.goto('/dashboard');
  await page.getByRole('link', { name: 'Open surplus_sweep' }).click();

  await expect(page).toHaveURL(/sweep=2026-05$/);
  await expect(page.getByText(/321/).first()).toBeVisible();

  await openTool(page, 'Emergency Fund');
  await expect(page.getByText(/321/)).toHaveCount(0);
  await openTool(page, 'Savings Goal');
  await expect(page.getByText(/321/).first()).toBeVisible();
});

test('the affordability check sends amounts in the body only', async ({ page }) => {
  const calls = await serve(page, []);
  await page.goto('/recommendation?tool=afford');
  const inputs = page.locator('main form input');
  await inputs.nth(0).fill('2345');
  await inputs.nth(1).fill('678');
  await page.locator('main form button[type=submit]').click();

  await expect.poll(() => calls.find(c => c.url.includes('/transaction/recommendation'))?.body).toEqual({ monthly: 2345, spend: 678 });
  expect(calls.filter(c => /2345|678/.test(c.url))).toEqual([]);
});
