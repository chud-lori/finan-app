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
    const own = await answer(url);
    const failed = own === 'fail';
    const data = own
      ?? (/\/(auth\/check|profile)$/.test(url.pathname) ? { user: { name: 'sam' }, preferences: { currency: 'USD', numberFormat: 'dot' } } : null);
    return route.fulfill({
      status: failed ? 500 : 200,
      headers: {
        'access-control-allow-origin': origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
      },
      json: failed ? { status: 0, message: 'Could not load' } : { status: 1, message: '', data },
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

  test('turning the comparison off stops its spinner', async ({ page }) => {
    const september = held();
    await mockApi(page, async (url) => {
      const key = analytics(url);
      if (key === '2026-9') await september.promise;
      return key && month(1000, 200);
    });
    await page.goto('/analytics?tab=Monthly&y=2026&m=10');
    const compare = page.getByRole('button', { name: 'vs Last Month' });
    await compare.click();
    await expect(compare.locator('.animate-spin')).toHaveCount(1);
    const none = page.getByRole('button', { name: 'None', exact: true });
    await none.click();
    await expect(compare).not.toHaveClass(/bg-teal-600/);
    await expect(none.locator('.animate-spin')).toHaveCount(0);
    september.release();
  });

  /** October's rows answer only when released; every other period answers at once. */
  async function openWithSlowOctober(page) {
    const october = held();
    const row = (name) => ({ id: name, description: name, category: 'food', type: 'expense', amount: 20, time: '2026-11-05T05:00:00Z' });
    let asked = 0;
    await mockApi(page, async (url) => {
      const range = url.pathname.split('/transaction/range/')[1];
      // The calendar pads its own request, so only the dialog asks from the 1st.
      if (range?.startsWith('2026-10-01')) { asked += 1; await october.promise; return { transactions: [row('October row')] }; }
      if (range) return { transactions: [row('November row')] };
      if (url.pathname.endsWith('/transaction/merchants')) return { merchants: [], total: 0 };
      return analytics(url) && { ...month(1000, 200), categories: [{ category: 'food', total: 120, count: 1 }, { category: 'travel', total: 80, count: 1 }] };
    });
    await page.goto('/analytics?tab=Monthly&y=2026&m=10');
    const open = (name) => page.locator('button, tr').filter({ hasText: new RegExp(`^\\W*${name}`, 'i') }).filter({ visible: true }).first().click();
    const dialog = page.getByRole('dialog');
    await open('food');
    await expect(dialog).toBeVisible();
    await expect.poll(() => asked).toBe(1);
    await page.getByRole('button', { name: 'Close' }).click();
    const land = async () => {
      const late = page.waitForResponse((res) => res.url().includes('/range/2026-10-01'));
      october.release();
      await (await late).finished();
      await page.waitForTimeout(300);
    };
    return { open, dialog, land };
  }

  test('rows that arrive after the month changed stay out of the new month', async ({ page }) => {
    const { open, dialog, land } = await openWithSlowOctober(page);
    await page.getByRole('button', { name: 'Nov', exact: true }).click();
    await expect(page.getByText('Category breakdown — Nov 2026')).toBeVisible();
    await land();
    await open('food');
    await expect(dialog.getByText('November row')).toBeVisible();
    await expect(dialog.getByText('October row')).toHaveCount(0);
  });

  test('rows that arrive late do not fill a dialog opened since', async ({ page }) => {
    const { dialog, land } = await openWithSlowOctober(page);
    await page.getByRole('button', { name: /^12 October 2026/ }).click();
    await expect(dialog).toBeVisible();
    await land();
    await expect(dialog.getByText('October row')).toHaveCount(0);
  });

  test('a failed month does not leave its error on the Range tab', async ({ page }) => {
    await mockApi(page, (url) => analytics(url) && 'fail');
    await page.goto('/analytics?tab=Monthly&y=2026&m=10');
    await expect(page.getByText(/could not load|couldn.t load/i).first()).toBeVisible();
    await page.getByRole('button', { name: 'Range', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Last 7 days' })).toBeVisible();
    await expect(page.getByText('Could not load', { exact: true })).toHaveCount(0);
  });

  test('old range figures go away while the next range loads and when it fails', async ({ page }) => {
    const year = held();
    await mockApi(page, async (url) => {
      const range = url.pathname.split('/transaction/range/')[1];
      if (!range) return null;
      if (/^\d{4}-01-01/.test(range)) { await year.promise; return 'fail'; }
      return { transactions: [], income: 700, expense: 0 };
    });
    await page.clock.setFixedTime(new Date('2026-06-11T09:00:00'));
    await page.goto('/analytics?tab=Range');
    await page.getByRole('button', { name: 'This month' }).click();
    await expect(page.getByText('$700').first()).toBeVisible();
    await page.getByRole('button', { name: 'This year' }).click();
    await expect(page.getByText('$700')).toHaveCount(0);
    year.release();
    await expect(page.getByText('Could not load')).toBeVisible();
    await expect(page.getByText('$700')).toHaveCount(0);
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

for (const [theme, colours] of /** @type {const} */ ([
  ['light', { grid: 'rgb(229, 231, 235)', label: 'rgb(98, 108, 124)', hover: 'rgba(15, 23, 42, 0.05)' }],
  ['dark', { grid: 'rgb(51, 65, 85)', label: 'rgb(148, 163, 184)', hover: 'rgba(148, 163, 184, 0.12)' }],
])) {
  test(`the yearly chart follows the ${theme} theme`, async ({ page }, info) => {
    await page.addInitScript((saved) => localStorage.setItem('theme', saved), theme);
    const monthly = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, income: i < 2 ? 0 : 3000 + i * 100, expense: i < 2 ? 0 : 1500 + i * 150 }));
    await mockApi(page, async (url) => analytics(url) && { ...month(38000, 24000), monthly });
    await page.goto('/analytics?tab=yearly&year=2026');
    const chart = page.locator('.recharts-wrapper').filter({ has: page.locator('.recharts-legend-wrapper') });
    await chart.scrollIntoViewIfNeeded();
    await expect(chart.locator('.recharts-legend-item')).toHaveText(['Income', 'Expense']);
    await expect(chart.locator('.recharts-cartesian-grid line').first()).toHaveCSS('stroke', colours.grid);
    await expect(chart.locator('.recharts-cartesian-axis-tick-value').first()).toHaveCSS('fill', colours.label);
    const box = await chart.boundingBox();
    await chart.hover({ position: { x: (box?.width ?? 0) * 0.6, y: 100 } });
    await expect(chart.locator('.recharts-tooltip-cursor')).toHaveCSS('fill', colours.hover);
    await page.screenshot({ path: info.outputPath(`${theme}.png`) });
  });
}

test('the category chart names every bar', async ({ page }) => {
  const categories = Array.from({ length: 10 }, (_, i) => ({ category: `group ${i}`, total: 1000 - i * 90, count: 2, type: 'expense' }));
  await mockApi(page, async (url) => analytics(url) && { ...month(6000, 5950), categories });
  await page.goto('/analytics?tab=monthly&year=2026&month=6');
  const chart = page.locator('.recharts-wrapper').filter({ has: page.locator('.recharts-layer.recharts-yAxis', { hasText: 'group' }) });
  await expect(chart.locator('.recharts-yAxis .recharts-cartesian-axis-tick-value')).toHaveCount(10);
});
