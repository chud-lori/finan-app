// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const GROUPS = { total: 320, groups: [{ group: 'essential', total: 320, pct: 100, categories: [{ _id: 'c1', name: 'groceries', total: 320, count: 4 }] }] };

/** `state.down` makes every save fail while loads keep working.
 * @param {import('@playwright/test').Page} page @param {{ down: boolean, goal?: any, hold?: Promise<void> }} state */
const serve = async (page, state) => {
  /** @type {{ method: string, path: string, body: any }[]} */
  const sent = [];
  /** @type {Record<string, any>} */
  const data = {
    '/category/group-summary': GROUPS,
    '/group-budget': { hasCaps: true, groups: [{ group: 'essential', cap: 400, spent: 320, pct: 80, over: false }] },
    '/transaction/ml-insights': { unavailable: true },
    '/transaction/runway': null,
    '/transaction/anomalies': { count: 0, anomalies: [] },
    '/transaction/explain': { topCategories: [], rolling: { currentTotal: 0, priorTotal: 0 } },
  };
  await page.addInitScript(() => { localStorage.setItem('username', 'sam'); localStorage.setItem('currency', 'USD'); });
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^.*\/api/, '');
    const isSave = !['GET', 'OPTIONS'].includes(request.method());
    const fails = isSave && state.down;
    if (isSave) sent.push({ method: request.method(), path, body: request.postDataJSON() });
    if (isSave && !fails && state.goal && request.method() === 'PATCH') Object.assign(state.goal, request.postDataJSON());
    if (state.hold && !isSave && path === '/goal/goals') await state.hold;
    return route.fulfill({
      status: fails ? 500 : 200,
      headers: {
        'access-control-allow-origin': new URL(request.frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE',
      },
      json: fails ? { status: 0, message: 'The save did not work' }
        : { status: 1, message: '', data: path === '/goal/goals' ? { goals: state.goal ? [state.goal] : [] } : path in data ? data[path] : {} },
    });
  });
  return sent;
};

const laptop = () => ({ id: 'g1', description: 'Laptop', price: 1500, savedAmount: 400.5, progress: 27, achieve: 0 });

test('a goal can be renamed and its amounts corrected', async ({ page }) => {
  const state = { down: false, goal: laptop() };
  const sent = await serve(page, state);
  await page.goto('/recommendation?tool=goal');
  await page.getByRole('button', { name: 'Edit Laptop' }).click();
  const form = page.getByRole('form', { name: 'Edit Laptop' });
  await expect(form.getByLabel('Name')).toBeFocused();
  await expect(form.getByLabel(/Saved so far/)).toHaveValue('400.50');
  await form.getByLabel('Name').fill('Work laptop');
  await form.getByLabel(/Saved so far/).fill('250.25');
  await form.getByRole('button', { name: 'Save changes' }).click();

  await expect(form).toHaveCount(0);
  await expect(page.getByText('Work laptop')).toBeVisible();
  await expect(page.getByText(/\$250\.25 \/ \$1,500/)).toBeVisible();
  expect(sent.at(-1)?.body).toEqual({ description: 'Work laptop', savedAmount: 250.25 });
});

test('an edit never sends back an amount that grew while the form was open', async ({ page }) => {
  /** @type {{ down: boolean, goal: any, hold?: Promise<void> }} */
  const state = { down: false, goal: laptop() };
  const sent = await serve(page, state);
  await page.goto('/recommendation?tool=goal');
  await page.getByTitle('Add savings').click();
  await page.getByLabel('Amount to add to Laptop').fill('500');
  let release = () => {};
  state.hold = new Promise((resolve) => { release = resolve; });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => sent.length).toBe(1);
  await page.getByRole('button', { name: 'Edit Laptop' }).click();
  const form = page.getByRole('form');
  await expect(form.getByLabel(/Saved so far/)).toHaveValue('400.50');
  const reloaded = page.waitForResponse(/\/goal\/goals/);
  release();
  await (await reloaded).finished();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

  await form.getByLabel('Name').fill('Work laptop');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => sent.at(-1)?.body).toEqual({ description: 'Work laptop' });
});

test('a goal edit that fails says so and keeps what was typed', async ({ page }) => {
  await serve(page, { down: true, goal: laptop() });
  await page.goto('/recommendation?tool=goal');
  await page.getByRole('button', { name: 'Edit Laptop' }).click();
  const form = page.getByRole('form', { name: 'Edit Laptop' });
  await form.getByLabel(/Target/).fill('1800');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('The save did not work')).toBeVisible();
  await expect(form.getByLabel(/Target/)).toHaveValue('1,800');

  await form.getByLabel(/Target/).fill('');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('A goal needs a name and a target amount')).toBeVisible();
});

for (const { action, run } of [
  { action: 'adding savings', run: async (/** @type {import('@playwright/test').Page} */ page) => {
    await page.getByTitle('Add savings').click();
    await page.getByLabel('Amount to add to Laptop').fill('20');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
  } },
  { action: 'marking it done', run: (/** @type {import('@playwright/test').Page} */ page) => page.getByTitle('Mark achieved').click() },
  { action: 'deleting it', run: (/** @type {import('@playwright/test').Page} */ page) => {
    page.once('dialog', dialog => dialog.accept());
    return page.getByTitle('Delete goal').click();
  } },
]) {
  test(`${action} says when it did not work`, async ({ page }) => {
    await serve(page, { down: true, goal: laptop() });
    await page.goto('/recommendation?tool=goal');
    await run(page);
    await expect(page.getByText('The save did not work')).toBeVisible();
  });
}

test('insights says when a category move or a cap was not saved', async ({ page }) => {
  const state = { down: true };
  const sent = await serve(page, state);
  await page.goto('/insights');
  await page.getByRole('button', { name: /Essential.*cat\./ }).click();
  await page.getByTitle('Move to group').selectOption('social');
  await expect(page.getByText('The save did not work')).toHaveCount(1);
  await page.getByRole('button', { name: /Re-classify categories/ }).click();
  await expect(page.getByText('The save did not work')).toHaveCount(2);

  await page.getByRole('button', { name: 'Edit caps' }).click();
  const cap = page.getByLabel('Monthly cap for Essential');
  await cap.fill('450');
  await cap.press('Enter');
  await expect(page.getByText('The save did not work')).toHaveCount(3);
  await expect(cap).toHaveValue('450');

  state.down = false;
  await cap.focus();
  await cap.blur();
  await expect.poll(() => sent.at(-1)?.path).toMatch(/group-budget/);
});
