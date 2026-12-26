// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');
const { yearRecap } = require('../lib/recap/fixtures');

const FULL = {
  '/recap/year': yearRecap(),
  '/transaction/recap': {
    available: true, monthLabel: 'December 2026', narrative: ['You kept more than you spent.'],
    tiles: [{ key: 'net', label: 'Kept', format: 'currency', value: 200, tone: 'positive' }],
  },
  '/gamification/summary': {
    health: null,
    streak: { current: 3, longest: 5, todayLogged: false },
    budgetWin: { won: true, month: '2026-12', budget: 500, spent: 400, saved: 100 },
    goals: [
      { id: 'a', description: 'Holiday', progress: 50, milestone: 50 },
      { id: 'b', description: 'Laptop', progress: 25, milestone: 25 },
    ],
  },
  '/api/recommendations': { recommendations: [{ id: 'n', type: 'tip', icon: '💡', title: 'A useful nudge', body: 'Body' }] },
};

const HANGS = Symbol('hangs');
const FAILS = Symbol('fails');

/** @returns {Promise<string[]>} the banner endpoints asked so far */
async function openDashboard(page, answers, now = '2027-01-03T12:00:00') {
  const asked = [];
  await page.clock.setFixedTime(new Date(now));
  await page.addInitScript(() => localStorage.setItem('username', 'sam'));
  await page.route(/\/api\//, async (route) => {
    const { pathname } = new URL(route.request().url());
    const banner = Object.keys(FULL).find(path => pathname.endsWith(path));
    if (banner) asked.push(banner);
    const answer = banner ? answers[banner] : null;
    if (answer === HANGS) return;
    const data = banner ? answer
      : pathname.endsWith('/api/transaction') ? { transactions: [], balance: { amount: 100 }, total: 0, page: 1, totalPages: 1 }
      : { user: { name: answers.user ?? 'sam' }, preferences: { currency: 'USD', numberFormat: 'dot' } };
    await route.fulfill({
      status: answer === FAILS ? 500 : 200,
      headers: {
        'access-control-allow-origin': new URL(route.request().frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
      },
      json: answer === FAILS ? { status: 0, message: 'broken' } : { status: 1, message: '', data },
    });
  });
  await page.goto('/dashboard');
  return asked;
}

const bannersOf = (page) => ({
  year: page.getByRole('link', { name: /Play the story/ }),
  month: page.getByRole('heading', { name: /Money Recap/ }),
  streak: page.getByText('day streak'),
  budgetWin: page.getByText(/Budget win in/),
  holiday: page.getByText('Holiday'),
  laptop: page.getByText('Laptop'),
  nudge: page.getByText('A useful nudge'),
});

async function expectOnly(page, name) {
  const banners = bannersOf(page);
  await expect(banners[name]).toBeVisible({ timeout: 15_000 });
  for (const [other, locator] of Object.entries(banners)) {
    if (other !== name) await expect(locator, `${other} beside ${name}`).toHaveCount(0);
  }
}

test('shows one banner, and dismissing it shows the next', async ({ page }) => {
  const asked = await openDashboard(page, FULL);
  await expectOnly(page, 'year');
  expect(new Set(asked)).toEqual(new Set(['/recap/year']));
  await page.getByRole('button', { name: 'Dismiss year in review' }).click();
  await expectOnly(page, 'month');
  await page.getByRole('button', { name: 'Dismiss money recap' }).click();
  for (const name of ['streak', 'budgetWin', 'holiday', 'laptop']) {
    await expectOnly(page, name);
    await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  }
  await expectOnly(page, 'nudge');

  await page.reload();
  await expectOnly(page, 'nudge');
});

test('opening the year recap makes room for the next banner', async ({ page }) => {
  await openDashboard(page, FULL);
  await bannersOf(page).year.click();
  await expect(page).toHaveURL(/\/recap$/);
  await page.goto('/dashboard');
  await expectOnly(page, 'month');
});

test('dismissing "log today" keeps the milestone and the next person\'s streak', async ({ page }) => {
  const summary = { streak: { current: 6, longest: 6, todayLogged: false } };
  const answers = { ...FULL, '/gamification/summary': summary };
  await openDashboard(page, answers, '2026-06-20T12:00:00');
  await expectOnly(page, 'streak');
  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expectOnly(page, 'nudge');
  await page.reload();
  await expectOnly(page, 'nudge');

  summary.streak = { current: 7, longest: 7, todayLogged: true };
  await page.reload();
  await expectOnly(page, 'streak');

  summary.streak = { current: 6, longest: 6, todayLogged: false };
  answers.user = 'kim';
  await page.reload();
  await expectOnly(page, 'streak');
});

test('a banner that fails, hangs or has nothing to say does not block the next', async ({ page }) => {
  await openDashboard(page, { ...FULL, '/recap/year': FAILS, '/transaction/recap': HANGS, '/gamification/summary': {} });
  await expectOnly(page, 'nudge');
});

test('a slow banner is waited for, never swapped in later', async ({ page }) => {
  await page.addInitScript(() => {
    window.sawOther = false;
    new MutationObserver(() => {
      if (/Money Recap|day streak|A useful nudge/.test(document.body?.innerText ?? '')) window.sawOther = true;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.route(/\/recap\/year/, async (route) => {
    await new Promise(resolve => setTimeout(resolve, 1500));
    await route.fallback();
  });
  await openDashboard(page, FULL);
  await page.waitForTimeout(1500);
  await expectOnly(page, 'year');
  expect(await page.evaluate(() => window.sawOther)).toBe(false);
});

test('an ordinary day asks for neither recap', async ({ page }) => {
  const asked = await openDashboard(page, FULL, '2026-06-20T12:00:00');
  await expectOnly(page, 'streak');
  expect(new Set(asked)).toEqual(new Set(['/gamification/summary']));
});
