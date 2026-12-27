// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const TRIP = { id: 'p1', name: 'Trip', budget: 0, startDate: '2026-06-01', closed: false };
const KITCHEN = { id: 'p2', name: 'Kitchen', budget: 0, startDate: '2026-01-01', closed: true };

/** Remembers the entry as the server would. `down` names the calls that fail, `lost` the ones that work but never answer.
 * @param {import('@playwright/test').Page} page
 * @param {{ project?: string | null, projects?: any[], down?: string }} [start] */
const open = async (page, { project = null, projects = [TRIP, KITCHEN], down = '' } = {}) => {
  const state = { down, lost: '', projects, loads: 0, /** @type {string[]} */ saves: [] };
  let entry = { id: 't1', description: 'Flight', category: 'travel', type: 'expense', amount: 400, currency: 'USD', time: '2026-06-10T12:00:00Z', transaction_timezone: 'UTC', project };
  const move = (/** @type {string | null} */ to) => { entry = { ...entry, project: to }; };
  const inProject = () => entry.project;
  await page.clock.setFixedTime(new Date('2026-06-15T12:00:00Z'));
  await page.addInitScript(() => { localStorage.setItem('username', 'sam'); localStorage.setItem('currency', 'USD'); });
  await page.route(/\/api\//, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^.*\/api/, '');
    const call = `${request.method()} ${path}`;
    const lost = state.lost !== '' && call.startsWith(state.lost);
    const missing = request.method() === 'DELETE' && path.split('/')[2] !== entry.project;
    const fails = missing || (state.down !== '' && call.startsWith(state.down));
    if (call === 'GET /projects') state.loads += 1;
    if (!['GET', 'OPTIONS'].includes(request.method())) {
      state.saves.push(call);
      if (!fails && request.method() === 'PATCH') entry = { ...entry, ...request.postDataJSON() };
      if (!fails && request.method() === 'POST') entry = { ...entry, project: path.split('/')[2] };
      if (!fails && request.method() === 'DELETE') entry = { ...entry, project: null };
    }
    if (lost) return route.abort();
    const data = path === '/transaction' ? { transactions: [entry], balance: { amount: 900 }, monthlyIncome: 0, monthlyExpense: entry.amount, monthlyBudget: 0, total: 1, page: 1, totalPages: 1 }
      : path === '/projects' ? { projects: state.projects }
      : path === '/transaction/category' ? { categories: ['travel', 'food'] }
      : path.endsWith('/tag') ? { tagged: 1 }
      : { user: { name: 'sam' }, preferences: { currency: 'USD' } };
    return route.fulfill({
      status: missing ? 404 : fails ? 500 : 200,
      headers: {
        'access-control-allow-origin': new URL(request.frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE',
      },
      json: { status: fails ? 0 : 1, message: fails ? 'Server is busy' : '', data },
    });
  });
  await page.goto('/dashboard');
  await expect(seen(page, 'button', 'Edit Flight')).toBeVisible();
  return Object.assign(state, { move, inProject });
};

// The phone form and the desktop row are both in the page, and only one of them shows.
/** @param {import('@playwright/test').Page} page @param {'button' | 'combobox' | 'textbox'} role @param {string} name */
const seen = (page, role, name) => page.getByRole(role, { name, exact: true }).filter({ visible: true });
/** @param {import('@playwright/test').Page} page */
const edit = (page) => seen(page, 'button', 'Edit Flight').click();
/** @param {import('@playwright/test').Page} page */
const save = (page) => seen(page, 'button', 'Save').click();

test('an entry can join a project, change to another and leave it, and nothing else is saved', async ({ page }) => {
  const api = await open(page);
  expect(api.loads).toBe(0);
  const project = seen(page, 'combobox', 'Project');

  for (const [from, to, call] of [
    ['', 'Trip', 'POST /projects/p1/tag'],
    ['p1', 'Kitchen', 'POST /projects/p2/tag'],
    ['p2', 'None', 'DELETE /projects/p2/tag/t1'],
  ]) {
    await edit(page);
    await expect(project).toHaveValue(from);
    await project.selectOption({ label: to });
    await save(page);
    await expect(project).toHaveCount(0);
    expect(api.saves.splice(0)).toEqual([call]);
  }
  await edit(page);
  await expect(project).toHaveValue('');
});

test('the project and the other edits save together', async ({ page }) => {
  const api = await open(page);
  await edit(page);
  await seen(page, 'textbox', 'Amount').fill('450');
  await seen(page, 'combobox', 'Project').selectOption({ label: 'Trip' });
  await save(page);
  await expect(page.getByText('−$450').filter({ visible: true })).toBeVisible();
  expect(api.saves).toEqual(['POST /projects/p1/tag', 'PATCH /transaction/t1']);
});

test('a project that does not save leaves the form open, unsaved and ready to try again', async ({ page }) => {
  const api = await open(page, { down: 'POST /projects' });
  await edit(page);
  await seen(page, 'textbox', 'Amount').fill('450');
  await seen(page, 'combobox', 'Project').selectOption({ label: 'Trip' });
  await save(page);
  await expect(page.getByText('Could not confirm the project change. No other edit was saved. Try again.')).toBeVisible();
  await expect(seen(page, 'textbox', 'Amount')).toHaveValue('450');
  expect(api.saves.splice(0)).toEqual(['POST /projects/p1/tag']);

  api.down = '';
  await save(page);
  await expect(page.getByText('−$450').filter({ visible: true })).toBeVisible();
  expect(api.saves).toEqual(['POST /projects/p1/tag', 'PATCH /transaction/t1']);
});

test('when only the project saves, the message says so and the next try sends the rest', async ({ page }) => {
  const api = await open(page, { project: 'p1', down: 'PATCH' });
  await edit(page);
  await seen(page, 'textbox', 'Amount').fill('450');
  await seen(page, 'combobox', 'Project').selectOption({ label: 'None' });
  await save(page);
  await expect(page.getByText('The project is saved, but your other edits are not. Server is busy')).toBeVisible();
  api.down = '';
  api.saves.length = 0;
  await save(page);
  await expect(page.getByText('−$450').filter({ visible: true })).toBeVisible();
  expect(api.saves).toEqual(['PATCH /transaction/t1']);
});

test('the choice is absent without projects, and a failed load can be retried', async ({ page }) => {
  const api = await open(page, { down: 'GET /projects' });
  await edit(page);
  await expect(page.getByText('Could not load your projects.').filter({ visible: true })).toBeVisible();
  api.down = '';
  await seen(page, 'button', 'Retry').click();
  await expect(seen(page, 'combobox', 'Project')).toBeVisible();

  await page.unrouteAll();
  const none = await open(page, { projects: [] });
  await edit(page);
  await expect.poll(() => none.loads).toBe(1);
  await expect(seen(page, 'combobox', 'Category')).toBeVisible();
  await expect(page.getByLabel('Project', { exact: true })).toHaveCount(0);
});

test('after a reply is lost, the next save starts from what the server holds', async ({ page }) => {
  for (const [pick, call, ends] of [['None', 'DELETE /projects/p2/tag/t1', null], ['Trip', 'POST /projects/p1/tag', 'p1']]) {
    const api = await open(page, { project: 'p1' });
    const project = seen(page, 'combobox', 'Project');
    await edit(page);
    await project.selectOption({ label: 'Kitchen' });
    api.lost = 'POST /projects';
    await save(page);
    await expect(page.getByText(/Could not .* the project/)).toBeVisible();
    expect(api.inProject()).toBe('p2');

    api.lost = '';
    api.saves.length = 0;
    await project.selectOption({ label: /** @type {string} */ (pick) });
    await save(page);
    await expect(page.getByText('Transaction updated')).toBeVisible();
    expect(api.saves).toEqual([call]);
    expect(api.inProject()).toBe(ends);
    await page.unrouteAll();
  }
});

test('an entry moved on another device is not reported as removed', async ({ page }) => {
  const api = await open(page, { project: 'p1' });
  const project = seen(page, 'combobox', 'Project');
  await edit(page);
  await seen(page, 'textbox', 'Amount').fill('450');
  await project.selectOption({ label: 'None' });
  api.move('p2');
  await save(page);
  await expect(page.getByText(/no longer in that project/)).toBeVisible();
  await expect(page.getByText('Transaction updated')).toHaveCount(0);
  await expect(project).toHaveValue('p2');
  await expect(seen(page, 'textbox', 'Amount')).toHaveValue('450');

  await project.selectOption({ label: 'None' });
  await save(page);
  await expect(page.getByText('Transaction updated')).toBeVisible();
  expect(api.inProject()).toBeNull();
});

test('each opened form reads the projects again, and a project outside the list is not shown as None', async ({ page }) => {
  const api = await open(page, { project: 'p9' });
  const project = seen(page, 'combobox', 'Project');
  await edit(page);
  await expect(project.locator('option:checked')).toHaveText('Project not listed');
  await seen(page, 'button', 'Cancel').click();

  api.projects = [TRIP, KITCHEN, { ...TRIP, id: 'p9', name: 'Garden' }];
  await edit(page);
  await expect(project.locator('option:checked')).toHaveText('Garden');
  expect(api.loads).toBe(2);
});

test('the project choice does not push Save out of the desktop row', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the phone layout is a form, not a row');
  /** @param {any[]} projects */
  const saveAt = async (projects) => {
    await page.unrouteAll();
    const api = await open(page, { projects });
    await edit(page);
    await expect.poll(() => api.loads).toBe(1);
    if (projects.length) await expect(seen(page, 'combobox', 'Project')).toBeVisible();
    return (await seen(page, 'button', 'Save').boundingBox())?.x ?? NaN;
  };
  for (const width of [640, 768, 820, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    const without = await saveAt([]);
    expect(await saveAt([TRIP, KITCHEN]), `Save at ${width}`).toBeLessThanOrEqual(without + 0.5);
  }
});
