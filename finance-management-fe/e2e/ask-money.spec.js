// @ts-check
// Every API call is answered here, so this runs without a backend, an account or the AI.
const { test, expect } = require('@playwright/test');

const entry = (/** @type {string} */ description, /** @type {number} */ amount, /** @type {string} */ category, /** @type {string} */ day) =>
  ({ _id: `${description}-${day}`, id: `${description}-${day}`, description, amount, category, type: 'expense', time: `${day}T12:00:00.000Z` });
const ENTRIES = [
  entry('New tyres', 180, 'vehicle', '2026-11-14'), entry('Yearly service', 95, 'vehicle', '2026-10-20'), entry('Full tank', 45, 'gasoline', '2026-12-12'),
  entry('Full tank', 40, 'gasoline', '2026-11-03'), entry('Full tank', 38.5, 'gasoline', '2026-10-08'), entry('Car wash', 21.5, 'vehicle', '2026-12-02'),
];
const ANSWER = {
  filter: { measure: 'total', type: 'spending', categories: ['gasoline', 'vehicle'], words: [], period: 'last_3_months', compare: '' },
  period: { from: '2026-09-29', to: '2026-12-28' }, value: 420, total: 420, count: 6,
  categories: [{ name: 'vehicle', total: 296.5, count: 3 }, { name: 'gasoline', total: 123.5, count: 3 }],
  entries: ENTRIES, compare: null,
};
const COMPARED = {
  ...ANSWER, filter: { ...ANSWER.filter, categories: ['food'], period: 'this_month', compare: 'last_month' },
  period: { from: '2026-12-01', to: '2026-12-28' }, value: 207.5, total: 207.5, count: 1,
  categories: [{ name: 'food', total: 207.5, count: 1 }], entries: [entry('Dinner with friends', 207.5, 'food', '2026-12-05')],
  compare: { period: { from: '2026-11-01', to: '2026-11-28' }, value: 160, total: 160, count: 4 },
};
const reply = (/** @type {any} */ answer, left = 9) => ({ status: answer ? 'answered' : 'cannot', answer, limit: 10, left });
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
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^.*\/api/, '');
    const answer = request.method() === 'OPTIONS' ? {} : await ai(request.method(), path, request.postDataJSON()) ?? data[path] ?? {};
    return route.fulfill({
      status: answer.httpStatus || 200,
      headers: {
        'access-control-allow-origin': new URL(request.frame().url()).origin, 'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE',
      },
      json: { status: answer.httpStatus ? 0 : 1, message: answer.message || '', code: answer.code, data: answer },
    });
  });
};

const status = (/** @type {Record<string, any>} */ over) => ({ available: true, enabled: true, limit: 10, left: 10, ...over });

/** @param {import('@playwright/test').Page} page @param {string} question */
const ask = async (page, question) => {
  await page.getByLabel('Your question').fill(question);
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
};
const card = (/** @type {import('@playwright/test').Page} */ page) => page.getByRole('region', { name: 'Ask your money a question' });

const homeLink = (/** @type {import('@playwright/test').Page} */ page) => page.getByRole('link', { name: 'Ask your money a question' });
/** @param {import('@playwright/test').Page} page */
const noLink = async (page) => {
  const answered = page.waitForResponse(/\/ai\/status/);
  await page.goto('/dashboard');
  await answered;
  await expect(page.getByRole('heading', { name: 'Transactions' })).toBeVisible();
  await expect(homeLink(page)).toHaveCount(0);
};

test('the homepage link opens the field, ready to type', async ({ page }, info) => {
  await serve(page, (_m, path) => (path === '/ai/status' ? status({}) : undefined));
  await page.goto('/dashboard');
  await expect(homeLink(page)).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('home.png') });
  await homeLink(page).click();
  await expect(page.getByLabel('Your question')).toBeFocused();
  await expect(page.getByLabel('Your question')).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Food is your biggest category.')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  const height = (await card(page).boundingBox())?.height ?? 0;
  expect(height).toBeGreaterThan(80);
  expect(height).toBeLessThan(400);
  // Nothing in the card may need a sideways scroll.
  expect(await card(page).evaluate((node) => [node, ...node.querySelectorAll('*:not(.sr-only)')].filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1).length)).toBe(0);
  await page.screenshot({ path: info.outputPath('insights.png') });
  // Opening Insights the normal way leaves the keyboard alone.
  await page.goto('/insights');
  await expect(page.getByLabel('Your question')).toBeVisible();
  await expect(page.getByLabel('Your question')).not.toBeFocused();
});

test('AI is off at first, says what it sends, and turns on in Settings', async ({ page }, info) => {
  let enabled = false;
  /** @type {any[]} */
  const saved = [];
  await serve(page, (method, path, body) => {
    if (path === '/ai/status') return status({ enabled });
    if (method === 'PATCH' && path === '/profile/preferences') { saved.push(body); enabled = body.aiQuestions; }
    return undefined;
  });
  await page.goto('/settings');
  const toggle = page.getByRole('switch', { name: 'Use Finan AI' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByText(/the question, your category names and today's date, with email/)).toBeVisible();
  await expect(page.getByText(/forecasts, alerts and trends in Insights do not use Finan AI/)).toBeVisible();
  await toggle.click();
  await expect(page.getByText('Finan AI is on. Ask a question in Insights.')).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('10 of 10 questions left today.')).toBeVisible();
  await expect(page.getByText(/type your question at the top of the page/).getByRole('link', { name: 'Insights' })).toHaveAttribute('href', '/insights');
  for (const width of [320, 1280]) {
    for (const theme of ['light', 'dark']) {
      await page.setViewportSize({ width, height: 800 });
      await page.evaluate(dark => document.documentElement.classList.toggle('dark', dark), theme === 'dark');
      await toggle.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`settings-${width}-${theme}.png`) });
    }
  }
  await toggle.click();
  await expect(page.getByText('Finan AI is off.')).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(saved).toEqual([{ aiQuestions: true }, { aiQuestions: false }]);
});

test('nothing about AI shows on a server without it', async ({ page }) => {
  await serve(page, (_m, path) => (path === '/ai/status' ? status({ available: false, enabled: false }) : undefined));
  await page.goto('/settings');
  await expect(page.getByText('Danger Zone')).toBeVisible();
  await expect(page.getByText('Use Finan AI')).toHaveCount(0);
  await page.goto('/insights');
  await expect(page.getByText('Food is your biggest category.')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await noLink(page);
});

test('Insights points to Settings while AI is off', async ({ page }) => {
  await serve(page, (_m, path) => (path === '/ai/status' ? status({ enabled: false }) : undefined));
  await page.goto('/insights');
  await expect(card(page).getByRole('link', { name: 'turn it on in Settings' })).toHaveAttribute('href', '/settings');
  await expect(page.getByLabel('Your question')).toHaveCount(0);
  await noLink(page);
});

for (const theme of ['light', 'dark']) {
  test(`a question is asked, answered and corrected in the ${theme} theme`, async ({ page }, info) => {
    /** @type {any[]} */
    const calls = [];
    /** @type {() => void} */
    let finish = () => {};
    const held = new Promise((resolve) => { finish = () => resolve(undefined); });
    await page.addInitScript((saved) => localStorage.setItem('theme', saved), theme);
    await serve(page, async (_m, path, body) => {
      if (path === '/ai/status') return status({});
      if (path === '/ai/ask') { calls.push(body); await held; return reply(ANSWER); }
      if (path === '/ai/answer') { calls.push(body); return reply({ ...ANSWER, filter: body.filter, value: 123.5, total: 123.5, count: 3, categories: [ANSWER.categories[1]], entries: ENTRIES.slice(2, 5) }); }
      return undefined;
    });
    await page.goto('/insights');
    const field = page.getByLabel('Your question');
    await expect(card(page).getByText('10 of 10 questions left today')).toBeVisible();
    if (info.project.name === 'Mobile Chrome') expect(await field.evaluate((node) => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(16);
    await page.screenshot({ path: info.outputPath('field.png') });

    await ask(page, 'How much did my car cost me in the last 3 months?');
    await expect(card(page).getByRole('status')).toHaveText('Working out your question');
    await expect(card(page).getByText(/Working out which entries you mean/)).toBeVisible();
    // A second press must not use a second question.
    await field.press('Enter');
    await page.waitForTimeout(900);
    await page.screenshot({ path: info.outputPath('waiting.png') });
    finish();

    const sentence = 'You spent $420 on gasoline and vehicle.';
    await expect(card(page).getByRole('status')).toHaveText(sentence);
    expect(calls).toEqual([{ question: 'How much did my car cost me in the last 3 months?', tz: expect.any(String) }]);
    await expect(card(page).getByText('29 Sept 2026 to 28 Dec 2026')).toBeVisible();
    await expect(card(page).getByText('$296.50')).toBeVisible();
    await expect(card(page).getByText('9 of 10 questions left today')).toBeVisible();
    await expect(card(page).getByText('Car wash')).toHaveCount(0);
    await card(page).getByRole('button', { name: 'Show all 6' }).click();
    await expect(card(page).getByText('Car wash')).toBeVisible();
    await expect.poll(() => card(page).locator('.animate-fade-in').evaluate((node) => getComputedStyle(node).opacity)).toBe('1');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: info.outputPath('answer.png'), fullPage: true });

    await card(page).getByRole('button', { name: 'Remove Vehicle' }).click();
    await expect(card(page).getByRole('status')).toHaveText('You spent $123.50 on gasoline.');
    await expect(card(page).getByText('You spent $123.50 on gasoline.').last()).toBeFocused();
    // Without the last one, the answer would cover all spending.
    await expect(card(page).getByRole('button', { name: /^Remove/ })).toHaveCount(0);
    await card(page).getByLabel('Period').selectOption('Last month');
    await expect(card(page).getByLabel('Period')).toHaveValue('last_month');
    await expect.poll(() => calls.length).toBe(3);
    expect(calls[1]).toEqual({ filter: { ...ANSWER.filter, categories: ['gasoline'] }, tz: expect.any(String) });
    expect(calls[2].filter).toMatchObject({ categories: ['gasoline'], period: 'last_month' });
  });
}

test('one tap on an example asks it, Enter asks, and Shift + Enter starts a new line', async ({ page }, info) => {
  /** @type {string[]} */
  const asked = [];
  await serve(page, (_m, path, body) => {
    if (path === '/ai/status') return status({});
    if (path === '/ai/ask') { asked.push(body.question); return reply(asked.length === 1 ? null : ANSWER); }
    return undefined;
  });
  await page.goto('/insights');
  const field = page.getByLabel('Your question');
  await card(page).getByRole('button', { name: 'Did I spend more than last month?' }).click();
  await expect(card(page).getByRole('status')).toHaveText("I can't answer that one.");
  await expect(field).toHaveValue('Did I spend more than last month?');
  expect(asked).toEqual(['Did I spend more than last month?']);

  await field.fill('How much on food');
  const oneLine = (await field.boundingBox())?.height ?? 0;
  await field.press('Shift+Enter');
  await field.pressSequentially('last month?');
  await expect(field).toHaveValue('How much on food\nlast month?');
  expect((await field.boundingBox())?.height ?? 0).toBeGreaterThan(oneLine);
  expect(asked).toHaveLength(1);
  await page.screenshot({ path: info.outputPath('two-lines.png') });
  // Enter while a word is still being composed only confirms the word.
  await field.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  expect(asked).toHaveLength(1);
  await field.press('Enter');
  await expect(card(page).getByRole('status')).toHaveText('You spent $420 on gasoline and vehicle.');
  expect(asked).toHaveLength(2);
});

test('a comparison gives both amounts with their dates', async ({ page }, info) => {
  await serve(page, (_m, path) => (path === '/ai/status' ? status({ limit: null, left: null }) : path === '/ai/ask' ? { ...reply(COMPARED), limit: null, left: null } : undefined));
  await page.goto('/insights');
  await ask(page, 'Did I eat out more than last month?');
  await expect(card(page).getByText('$47.50 more than 1 Nov 2026 to 28 Nov 2026.')).toBeVisible();
  await expect(card(page).getByText('$160', { exact: true })).toBeVisible();
  await expect(card(page).getByText(/left today/)).toHaveCount(0);
  await expect.poll(() => card(page).locator('.animate-fade-in').evaluate((node) => getComputedStyle(node).opacity)).toBe('1');
  await page.screenshot({ path: info.outputPath('comparison.png') });
});

test('an answer with nothing in it says where it looked', async ({ page }) => {
  await serve(page, (_m, path) => (path === '/ai/status' ? status({}) : path === '/ai/ask' ? reply({ ...ANSWER, value: null, total: 0, count: 0, categories: [], entries: [] }) : undefined));
  await page.goto('/insights');
  await ask(page, 'What did my car cost?');
  await expect(card(page).getByText('Looked at gasoline and vehicle from 29 Sept 2026 to 28 Dec 2026.')).toBeVisible();
  await expect(card(page).getByRole('button', { name: 'Remove Vehicle' })).toBeVisible();
});

test('a question it cannot answer, a failure and a used-up limit are said plainly', async ({ page }, info) => {
  /** @type {any[]} */
  const replies = [
    reply(null),
    { httpStatus: 502, code: 'AI_FAILED', message: 'The AI did not answer. Please try again.' },
    { httpStatus: 429, code: 'AI_LIMIT', message: "You have used all of today's questions. They come back tomorrow." },
  ];
  await serve(page, (_m, path) => (path === '/ai/status' ? status({}) : path === '/ai/ask' ? replies.shift() : undefined));
  await page.goto('/insights');
  await ask(page, 'Should I buy a house?');
  await expect(card(page).getByRole('status')).toHaveText("I can't answer that one.");
  await expect(card(page).getByText(/I can add up, count, average or compare/)).toBeVisible();
  await page.screenshot({ path: info.outputPath('cannot.png') });
  await ask(page, 'What did I spend on coffee?');
  await expect(card(page).getByRole('alert')).toHaveText('The AI did not answer. Please try again.');
  await expect(page.getByLabel('Your question')).toHaveValue('What did I spend on coffee?');
  await expect(page.getByLabel('Your question')).toBeEnabled();
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(card(page).getByRole('alert')).toContainText("all of today's questions");
  // With no questions left, an example would only fail.
  await expect(card(page).getByRole('list', { name: 'Example questions' })).toHaveCount(0);
  await expect(card(page).getByText('0 of 10 questions left today. They come back tomorrow.')).toBeVisible();
});

test('See inside lists a category with AI off', async ({ page }, info) => {
  let total = 4;
  await serve(page, (_m, path) => {
    if (path === '/ai/status') return status({ enabled: false });
    if (path === '/transaction/expense') return { transactions: [entry('Weekly groceries', 90, 'food', '2026-12-05'), ...['01', '02', '03'].map((d) => entry('Iced latte', 12.5, 'food', `2026-12-${d}`))], total };
    return undefined;
  });
  await page.goto('/insights');
  await page.getByRole('button', { name: 'See inside Food' }).click();
  const dialog = page.getByRole('dialog', { name: 'Inside Food' });
  await expect(dialog.getByText('$127.50 this month, 4 entries')).toBeVisible();
  await expect(dialog.getByText('Iced latte × 3')).toBeVisible();
  await expect(dialog.getByText('$37.50')).toBeVisible();
  await page.screenshot({ path: info.outputPath('inside.png') });
  await expect(async () => { await dialog.getByRole('button', { name: 'Close' }).click({ timeout: 500 }); await expect(dialog).toHaveCount(0, { timeout: 500 }); }).toPass();
  total = 130;
  await page.getByRole('button', { name: 'See inside Food' }).click();
  await expect(dialog.getByText('The 4 biggest of 130 entries this month')).toBeVisible();
  await expect(dialog.getByText('$127.50')).toHaveCount(0);
  await expect(dialog.getByText('Iced latte')).toHaveCount(3);
});
