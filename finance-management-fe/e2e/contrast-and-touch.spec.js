// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const NOW = new Date().toISOString();
const DATA = {
  transactions: [
    { id: 't1', description: 'Lunch', category: 'food', type: 'expense', amount: 12.5, time: NOW, transaction_timezone: 'UTC' },
    { id: 't2', description: 'Pay', category: 'salary', type: 'income', amount: 2000, time: NOW, transaction_timezone: 'UTC' },
  ],
  balance: { amount: 900 }, monthlyIncome: 2000, monthlyExpense: 1500, monthlyBudget: 1800, total: 60, page: 1, totalPages: 3,
};

/** @param {import('@playwright/test').Page} page */
async function serve(page) {
  await page.route(/\/api\//, (route) => route.fulfill({
    headers: {
      'access-control-allow-origin': new URL(route.request().frame().url()).origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'content-type',
    },
    json: { status: 1, message: '', data: new URL(route.request().url()).pathname.endsWith('/api/transaction') ? DATA : { user: { name: 'sam' }, preferences: { currency: 'USD' }, identity: { monthsTracked: 3, avgMonthlyIncome: 4000, avgMonthlyExpense: 2500, avgSavingsRate: 37 } } },
  }));
}

/** Text on plain backgrounds that is harder to read than 4.5:1, or 3:1 when large. */
const hardToRead = () => {
  const pen = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
  /** @param {string} colour @returns {number[]} */
  const read = (colour) => {
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = colour;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  /** @param {number[]} top @param {number[]} under */
  const blend = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
  /** @param {number[]} colour */
  const light = (colour) => {
    const [r, g, b] = colour.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const found = [];
  for (const node of document.querySelectorAll('body *')) {
    const text = [...node.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
    if (!/[\p{L}\d]/u.test(text) || !node.checkVisibility({ visibilityProperty: true }) || node.closest('.sr-only, option, script, style, :disabled')) continue;
    const layers = [];
    let plain = true;
    for (let at = /** @type {Element | null} */ (node); at; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.backgroundImage !== 'none') plain = false;
      const colour = read(style.backgroundColor);
      if (colour[3]) layers.push(colour);
      if (colour[3] === 1) break;
    }
    if (!plain) continue;
    const under = layers.reduceRight((base, layer) => blend(layer, base), [255, 255, 255]);
    const style = getComputedStyle(node);
    const [a, b] = [light(blend(read(style.color), under)), light(under)].sort((x, y) => y - x);
    const size = parseFloat(style.fontSize);
    const needed = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
    const ratio = (a + 0.05) / (b + 0.05);
    if (ratio < needed) found.push(`${ratio.toFixed(2)} ${text.slice(0, 40)}`);
  }
  return found;
};

for (const theme of ['light', 'dark']) {
  for (const path of ['/login', '/register', '/forgot-password', '/dashboard', '/add']) {
    test(`text on ${path} is readable in the ${theme} theme`, async ({ page }) => {
      await serve(page);
      await page.addInitScript((saved) => { localStorage.setItem('theme', saved); localStorage.setItem('username', 'sam'); }, theme);
      await page.goto(path, { waitUntil: 'networkidle' });
      if (path === '/dashboard') await expect(page.getByText('Lunch', { exact: true }).filter({ visible: true })).toBeVisible();
      expect(await page.evaluate(hardToRead)).toEqual([]);
    });
  }
}

for (const theme of ['light', 'dark']) {
  test(`the figures on /profile are readable in the ${theme} theme`, async ({ page }) => {
    await serve(page);
    await page.addInitScript((saved) => { localStorage.setItem('theme', saved); localStorage.setItem('username', 'sam'); }, theme);
    await page.goto('/profile');
    const label = page.getByText('Avg Monthly Expense', { exact: true });
    await expect(label).toBeVisible();
    // Opacity fades the text without changing its colour, so the measure above cannot see it.
    await expect.poll(() => label.evaluate((node) => {
      let shown = 1;
      for (let at = /** @type {Element | null} */ (node); at; at = at.parentElement) shown *= Number(getComputedStyle(at).opacity);
      return shown;
    })).toBe(1);
    expect(await page.evaluate(hardToRead)).toEqual([]);
  });
}

for (const theme of ['light', 'dark']) {
  for (const path of ['/about', '/help', '/contact', '/privacy', '/terms', '/security']) {
    test(`text on ${path} is readable in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript((saved) => localStorage.setItem('theme', saved), theme);
      await page.goto(path);
      for (const fold of await page.locator('main summary:visible').all()) await fold.click();
      expect(await page.evaluate(hardToRead)).toEqual([]);
    });
  }
}

test('the landing page stays light and readable with the dark theme saved', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('dark');
  expect(await page.evaluate(hardToRead)).toEqual([]);

  await page.locator('footer a[href="/register"]').first().click();
  await expect(page).toHaveURL(/register/);
  await expect(page.locator('html')).toHaveClass(/dark/);
});

test('phone controls are easy to hit and fields do not make iOS zoom', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'only the phone layout has these sizes');
  await serve(page);
  for (const path of ['/login', '/register']) {
    await page.goto(path);
    const sizes = await page.locator('form input').evaluateAll((fields) => fields.map((field) => parseFloat(getComputedStyle(field).fontSize)));
    expect(sizes.length).toBeGreaterThan(1);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16);
  }
  await page.addInitScript(() => localStorage.setItem('username', 'sam'));
  await page.goto('/dashboard');
  const rowActions = ['Repeat Lunch', 'Edit Lunch'].map((name) => page.getByRole('button', { name }).filter({ visible: true }));
  for (const control of [page.getByTitle('Correct your balance'), page.getByTitle('Edit budget for this month'), ...rowActions]) {
    const box = await control.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(40);
  }
  // Tapping near an edge, not on the pencil itself.
  await page.getByTitle('Edit budget for this month').tap({ position: { x: 5, y: 40 } });
  await expect(page.getByLabel('Budget for this month', { exact: true })).toBeVisible();
});

for (const theme of ['light', 'dark']) {
  test(`the debt planner choices are readable in the ${theme} theme`, async ({ page }) => {
    await serve(page);
    await page.addInitScript((saved) => { localStorage.setItem('theme', saved); localStorage.setItem('username', 'sam'); }, theme);
    await page.goto('/recommendation?tool=debt');
    await expect(page.getByRole('button', { name: /Smallest balance first/ })).toBeVisible();
    expect(await page.evaluate(hardToRead)).toEqual([]);
  });
}
