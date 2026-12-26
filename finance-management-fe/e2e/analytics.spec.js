// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const month = (income, expense) => ({
  availableYears: [2026],
  monthStats: { income, expense },
  categories: [{ category: 'food', total: expense, count: 4 }],
  monthly: [],
});

/** Answers with `answer(url)`, which may be a promise that settles late. */
async function mockApi(page, answer) {
  await page.addInitScript(() => localStorage.setItem('username', 'sam'));
  await page.route(/\/api\//, async (route) => {
    const url = new URL(route.request().url());
    const origin = new URL(route.request().frame().url()).origin;
    const data = await answer(url)
      ?? (/\/(auth\/check|profile)$/.test(url.pathname) ? { user: { name: 'sam' }, preferences: { currency: 'USD', numberFormat: 'dot' } } : null);
    return route.fulfill({
      headers: {
        'access-control-allow-origin': origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
      },
      json: { status: 1, message: '', data },
    }).catch(() => {});
  });
}

const held = () => {
  let release = () => {};
  const promise = new Promise((resolve) => { release = () => resolve(null); });
  return { promise, release };
};

const analytics = (url) => (url.pathname.endsWith('/transaction/analytics')
  ? `${url.searchParams.get('year')}-${url.searchParams.get('month') ?? 'all'}` : null);

test.describe('Analytics', () => {
  test('a slow month does not replace the one picked after it', async ({ page }) => {
    const october = held();
    await mockApi(page, async (url) => {
      const key = analytics(url);
      if (key === '2026-10') { await october.promise; return month(3650, 2238); }
      return key && month(3200, 2470);
    });
    await page.goto('/analytics?tab=Monthly&y=2026&m=9');
    await page.getByRole('button', { name: 'Oct', exact: true }).click();
    await page.getByRole('button', { name: 'Nov', exact: true }).click();
    await expect(page.getByText('$3,200').first()).toBeVisible();

    const late = page.waitForResponse((res) => analytics(new URL(res.url())) === '2026-10');
    october.release();
    await (await late).finished();
    await page.waitForTimeout(300);
    await expect(page.getByText('$3,200').first()).toBeVisible();
    await expect(page.getByText('$3,650')).toHaveCount(0);
  });

  test('a slow comparison does not replace the one picked after it', async ({ page }) => {
    const september = held();
    await mockApi(page, async (url) => {
      const key = analytics(url);
      if (key === '2026-9') { await september.promise; return month(1000, 50); }
      if (key === '2026-all') return { ...month(1000, 1200), categories: [{ category: 'food', total: 1200, avgMonthly: 160, count: 12 }] };
      return key && month(1000, 200);
    });
    await page.goto('/analytics?tab=Monthly&y=2026&m=10');
    await page.getByRole('button', { name: 'vs Last Month' }).click();
    await page.getByRole('button', { name: 'vs My Average' }).click();
    const change = page.getByText(/25(\.0)?%/).filter({ visible: true });
    await expect(change).toHaveCount(1);

    const late = page.waitForResponse((res) => analytics(new URL(res.url())) === '2026-9');
    september.release();
    await (await late).finished();
    await page.waitForTimeout(300);
    await expect(change).toHaveCount(1);
  });
});

for (const [timezoneId, now] of [['Asia/Jakarta', '2026-12-27T05:30:00+07:00'], ['America/Bogota', '2026-12-27T22:30:00-05:00']]) {
  test.describe(timezoneId, () => {
    test.use({ timezoneId });

    test('range presets ask for local days, and the last one picked wins', async ({ page }) => {
      await page.clock.setFixedTime(new Date(now));
      const asked = [];
      const slow = held();
      await mockApi(page, async (url) => {
        const range = url.pathname.split('/transaction/range/')[1];
        if (!range) return null;
        asked.push(range);
        if (range.startsWith('2026-01-01')) { await slow.promise; return { transactions: [], income: 9000, expense: 0 }; }
        return { transactions: [], income: 700, expense: 0 };
      });
      await page.goto('/analytics?tab=Range');
      await page.getByRole('button', { name: 'This year' }).click();
      await page.getByRole('button', { name: 'This month' }).click();
      await expect(page.getByText('$700').first()).toBeVisible();
      expect(asked).toEqual(['2026-01-01/2026-12-27', '2026-12-01/2026-12-27']);

      const late = page.waitForResponse((res) => res.url().includes('/range/2026-01-01'));
      slow.release();
      await (await late).finished();
      await page.waitForTimeout(300);
      await expect(page.getByText('$700').first()).toBeVisible();
      await expect(page.getByText('$9,000')).toHaveCount(0);
    });
  });
}
