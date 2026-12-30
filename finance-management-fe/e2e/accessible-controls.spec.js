// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

const NOW = new Date().toISOString();
const entry = (id, description, amount, category = 'food', type = 'expense') =>
  ({ id, description, category, type, amount, time: NOW, transaction_timezone: 'UTC' });
const ENTRIES = [entry('t1', 'Lunch', 12.5), entry('t2', 'Pay', 2000, 'salary', 'income'), entry('t3', 'Bus', 3, 'transport')];

/** @type {Record<string, any>} */
const DATA = {
  '/profile': { user: { name: 'sam', username: 'sam' }, preferences: { currency: 'USD', numberFormat: 'dot', weekStartsOn: 'monday' }, account: { hasPassword: true } },
  '/transaction': { transactions: ENTRIES, balance: { amount: 900 }, monthlyIncome: 2000, monthlyExpense: 400, monthlyBudget: 1800, total: 3, page: 1, totalPages: 1 },
  '/transaction/active-months': { months: [NOW.slice(0, 7)] },
  '/transaction/category': { categories: ['food', 'groceries', 'transport'] },
  '/transaction/analytics': { monthStats: { income: 2000, expense: 400 }, categories: [{ category: 'food', total: 400, count: 3 }], monthly: [], availableYears: [2026] },
  '/auth/sessions': { sessions: [{ id: 's1', isCurrent: true, lastSeen: NOW, device: { name: 'Work laptop', os: 'macOS' } }] },
};

/** @param {import('@playwright/test').Page} page @param {Record<string, any>} [answers] */
async function serve(page, answers = {}) {
  /** @type {string[]} */
  const sent = [];
  await page.addInitScript(() => { localStorage.setItem('username', 'sam'); localStorage.setItem('currency', 'USD'); });
  await page.route(/\/api\//, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^.*\/api/, '');
    if (!['GET', 'OPTIONS'].includes(request.method())) sent.push(`${request.method()} ${path}`);
    const data = answers[path] ?? DATA[path] ?? (path.startsWith('/transaction/range') ? answers.range ?? { income: 0, expense: 0, transactions: [] } : { user: { name: 'sam' } });
    return route.fulfill({
      headers: {
        'access-control-allow-origin': new URL(request.frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE',
      },
      json: { status: 1, message: '', data },
    });
  });
  return sent;
}

/** @param {import('@playwright/test').Page} page */
const focusIsInDialog = (page) => page.evaluate(() => !!document.activeElement?.closest('dialog'));

/** @param {import('@playwright/test').Page} page */
async function staysInDialog(page) {
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await focusIsInDialog(page)).toBe(true);
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab');
    const outside = await page.evaluate(() => document.activeElement !== document.body && !document.activeElement?.closest('dialog'));
    expect(outside).toBe(false);
  }
}

test.describe('with a keyboard', () => {
  test.skip(({ isMobile }) => !!isMobile, 'keyboard use is checked on the desktop layout');

  test('a category can be searched, chosen and created', async ({ page }) => {
    await serve(page);
    await page.goto('/add');
    const field = page.getByRole('button', { name: /Select or create a category/ });
    await field.press('Enter');
    const search = page.getByRole('textbox', { name: 'Search categories' });
    await expect(search).toBeFocused();
    await search.fill('gro');
    await search.press('ArrowDown');
    await page.keyboard.press('Enter');
    const chosen = page.getByRole('button', { name: 'Groceries' });
    await expect(chosen).toBeFocused();

    await chosen.press('Enter');
    await search.press('Tab');
    await expect(page.getByRole('button', { name: 'Groceries' }).last()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(search).toHaveCount(0);
    await expect(chosen).toBeFocused();

    await chosen.press('Enter');
    await search.fill('pottery');
    await search.press('Enter');
    await expect(page.getByRole('button', { name: 'Pottery' })).toBeFocused();
    await page.getByRole('button', { name: 'Clear category' }).press('Enter');
    await expect(field).toBeFocused();
  });

  test('an exact category wins over a longer one that comes first', async ({ page }) => {
    await serve(page, { '/transaction/category': { categories: ['car insurance', 'car'] } });
    await page.goto('/add');
    await page.getByRole('button', { name: /Select or create a category/ }).press('Enter');
    await page.getByRole('textbox', { name: 'Search categories' }).fill('car');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Car', exact: true })).toBeFocused();
  });

  test('Enter creates what was typed, and arrow keys choose a match', async ({ page }) => {
    await serve(page, { '/transaction/category': { categories: ['carpet', 'pet food'] } });
    await page.goto('/add');
    const search = page.getByRole('textbox', { name: 'Search categories' });
    await page.getByRole('button', { name: /Select or create a category/ }).press('Enter');
    await search.fill('pet');
    await page.keyboard.press('Enter');
    const pet = page.getByRole('button', { name: 'Pet', exact: true });
    await expect(pet).toBeFocused();

    await page.getByRole('button', { name: 'Clear category' }).press('Enter');
    await page.getByRole('button', { name: /Select or create a category/ }).press('Enter');
    await search.fill('pet');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('button', { name: 'Pet Food' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect(search).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Carpet' })).toBeFocused();
  });

  test('Escape closes a hovered help tip and leaves focus where it was', async ({ page }) => {
    await serve(page);
    await page.goto('/dashboard');
    const search = page.getByPlaceholder('Search description…');
    await search.focus();
    await page.getByRole('button', { name: 'More info' }).first().hover();
    await expect(page.getByRole('tooltip')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await expect(search).toBeFocused();
  });

  test('the delete account dialog keeps focus, closes on Escape and gives focus back', async ({ page }) => {
    await serve(page);
    await page.goto('/settings');
    const opener = page.getByRole('button', { name: 'Delete', exact: true });
    await opener.press('Enter');
    await staysInDialog(page);
    await expect(page.getByRole('dialog', { name: 'Delete account' }).getByLabel(/to confirm/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test('the confirm dialog keeps focus and closes on Escape', async ({ page }) => {
    const sent = await serve(page);
    await page.goto('/dashboard');
    const opener = page.getByRole('button', { name: 'Delete Lunch' });
    await opener.press('Enter');
    await staysInDialog(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(sent).toEqual([]);
  });

  test('the transactions behind a figure open in a dialog that keeps focus', async ({ page }) => {
    await serve(page);
    await page.goto('/analytics');
    await page.getByTitle('View transactions in this category').filter({ visible: true }).first().press('Enter');
    await staysInDialog(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('Escape closes the account menu, the month list and the calendar', async ({ page }) => {
    await serve(page);
    await page.goto('/dashboard');
    const account = page.getByRole('button', { name: 'sam, account menu' });
    await account.press('Enter');
    await expect(page.getByRole('link', { name: 'Security & account' })).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('link', { name: 'Security & account' })).toHaveCount(0);
    await expect(account).toBeFocused();

    const month = page.locator('main').getByRole('button', { name: /^\w{3} \d{4}$/ });
    await month.press('Enter');
    await expect(month).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(month).toHaveCount(1);
    await expect(month).toBeFocused();

    // Tall enough to show the date field: scrolling closes the calendar.
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto('/add');
    const date = page.getByRole('button', { name: /\d{4}, \d{2}:\d{2}$/ });
    await date.press('Enter');
    await expect(page.getByRole('gridcell', { selected: true }).getByRole('button')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('grid')).toHaveCount(0);
    await expect(date).toBeFocused();
  });

  test('a help tip opens on focus and closes on Escape', async ({ page }) => {
    await serve(page);
    await page.goto('/dashboard');
    await page.keyboard.press('Tab');
    await page.getByRole('button', { name: 'More info' }).first().focus();
    await expect(page.getByRole('tooltip')).toContainText('What you have now');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });
});

test.describe('on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'these controls only exist on the phone layout');

  test('an entry can be deleted without a swipe', async ({ page }) => {
    const sent = await serve(page);
    await page.goto('/dashboard');
    await expect(page.getByRole('button', { name: 'Delete' }).filter({ visible: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Edit Lunch' }).filter({ visible: true }).tap();
    await page.getByRole('button', { name: 'Delete Lunch' }).filter({ visible: true }).tap();
    const dialog = page.getByRole('dialog', { name: 'Delete this transaction?' });
    await expect(dialog).toContainText('Lunch, $12.50');
    await dialog.getByRole('button', { name: 'Cancel' }).tap();
    expect(sent).toEqual([]);
    await page.getByRole('button', { name: 'Delete Lunch' }).filter({ visible: true }).tap();
    await dialog.getByRole('button', { name: 'Delete' }).tap();
    await expect(page.getByRole('status').filter({ hasText: 'Transaction deleted' })).toBeVisible();
    expect(sent).toEqual(['DELETE /transaction/t1']);
    await expect(page.getByPlaceholder('Description', { exact: true })).toHaveCount(0);
  });

  test('a swipe still shows Delete', async ({ page }) => {
    await serve(page);
    await page.goto('/dashboard');
    const text = page.getByText('Lunch', { exact: true }).filter({ visible: true });
    await expect(text).toBeVisible();
    for (const [type, x] of /** @type {[string, number][]} */ ([['touchstart', 300], ['touchmove', 280], ['touchmove', 200], ['touchend', 200]])) {
      await text.evaluate((node, [name, clientX]) => {
        // A plain event, because WebKit does not let a page build a Touch.
        const event = new Event(String(name), { bubbles: true, cancelable: true });
        node.dispatchEvent(Object.assign(event, { touches: name === 'touchend' ? [] : [{ clientX, clientY: 300 }] }));
      }, [type, x]);
    }
    await page.getByRole('button', { name: 'Delete', exact: true }).filter({ visible: true }).tap();
    await expect(page.getByRole('dialog')).toContainText('Lunch, $12.50');
  });

  test('a message leaves the bottom bar free', async ({ page }) => {
    await serve(page);
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'Edit Lunch' }).filter({ visible: true }).tap();
    await page.getByLabel('Amount', { exact: true }).filter({ visible: true }).fill('');
    await page.getByRole('button', { name: 'Save', exact: true }).tap();
    const message = page.getByText('Enter a valid amount').locator('..');
    await expect(message).toBeVisible();
    const add = await page.getByRole('link', { name: 'Add Transaction' }).boundingBox();
    const box = await message.boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThan(add?.y ?? 0);
    expect(box?.x).toBeGreaterThan(8);
  });

  test('a help tip opens on the first tap and closes on the second', async ({ page }) => {
    await serve(page);
    await page.goto('/dashboard');
    const help = page.getByRole('button', { name: 'More info' }).first();
    await help.tap();
    await expect(page.getByRole('tooltip')).toBeVisible();
    await help.tap();
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });

  test('a missing page has no app navigation', async ({ page }) => {
    await page.goto('/no-such-page');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Insights' })).toBeHidden();
  });

  test('the income label is shown in full', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await serve(page);
    await page.goto('/dashboard');
    const label = page.getByText('Income this month');
    await expect(label).toBeVisible();
    expect(await label.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  });
});

/** @param {import('@playwright/test').Page} page @param {string} name @param {boolean} isMobile */
async function askToDelete(page, name, isMobile) {
  if (isMobile) await page.getByRole('button', { name: `Edit ${name}` }).filter({ visible: true }).click();
  await page.getByRole('button', { name: `Delete ${name}` }).filter({ visible: true }).click();
}

/** Keeps every delete waiting until the returned function is called. @param {import('@playwright/test').Page} page */
async function holdDeletes(page) {
  /** @type {() => void} */
  let release = () => {};
  const released = new Promise((done) => { release = () => done(undefined); });
  await page.route(/\/api\/transaction\/t\d$/, async (route) => { await released; await route.fallback(); });
  return release;
}

test('a double tap on Delete does not answer the dialog it opens', async ({ page, hasTouch }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sent = await serve(page);
  await page.goto('/dashboard');
  /** @param {{ x: number, y: number }} at */
  const tap = ({ x, y }) => (hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  /** @param {import('@playwright/test').Locator} control */
  const middle = async (control) => {
    const box = await control.boundingBox();
    if (!box) throw new Error('not on screen');
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const dialog = page.getByRole('dialog');
  await askToDelete(page, 'Lunch', true);
  const confirm = dialog.getByRole('button', { name: 'Delete' });
  const onConfirm = await middle(confirm);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  const onOpener = await middle(page.getByRole('button', { name: 'Delete Lunch' }).filter({ visible: true }));

  for (const second of [onConfirm, { x: 195, y: 20 }]) {
    await tap(onOpener);
    await expect(dialog).toBeVisible();
    for (let i = 0; i < 5; i++) { await page.waitForTimeout(150); await tap(second); }
    await expect(dialog).toBeVisible();
    expect(sent).toEqual([]);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
  }
  await tap(onOpener);
  await confirm.click();
  await expect.poll(() => sent).toEqual(['DELETE /transaction/t1']);
});

test('a finished delete leaves the form of another entry open', async ({ page, isMobile }) => {
  await serve(page);
  const release = await holdDeletes(page);
  await page.goto('/dashboard');
  await askToDelete(page, 'Lunch', isMobile);
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Edit Bus' }).filter({ visible: true }).click();
  const description = page.getByRole('textbox', { name: 'Description', exact: true }).filter({ visible: true });
  await description.fill('Bus to work');
  release();
  await expect(page.getByText('Transaction deleted')).toBeVisible();
  await expect(description).toHaveValue('Bus to work');
});

test('a message that arrives while a dialog is open can be read and dismissed', async ({ page, isMobile }) => {
  await serve(page);
  const release = await holdDeletes(page);
  await page.goto('/dashboard');
  await askToDelete(page, 'Lunch', isMobile);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await askToDelete(page, 'Bus', isMobile);
  await expect(dialog).toContainText('Bus');
  release();
  await expect(page.getByRole('status').filter({ hasText: 'Transaction deleted' })).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss' }).click({ timeout: 2000 });
  await expect(page.getByText('Transaction deleted')).toHaveCount(0);
  await expect(dialog).toContainText('Bus');
});

test('the delete account dialog stays open while the account is being deleted', async ({ page }) => {
  await serve(page);
  await page.route(/\/api\/auth\/account$/, () => {});
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete account' });
  await dialog.getByLabel(/to confirm/).fill('sam');
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
  }
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((node) => node.matches(':modal'))).toBe(true);
});

for (const [saved, first] of [['monday', 'Mo'], ['sunday', 'Su']]) {
  test(`the calendar starts on ${saved} and uses the app colour`, async ({ page }) => {
    await page.addInitScript((day) => localStorage.setItem('weekStartsOn', day), saved);
    await serve(page, { '/profile': { preferences: { currency: 'USD', weekStartsOn: saved } } });
    await page.goto('/add', { waitUntil: 'networkidle' });
    const date = page.getByRole('button', { name: /\d{4}, \d{2}:\d{2}$/ });
    // The calendar closes when the page scrolls, so scroll first.
    await date.evaluate((node) => new Promise((done) => { node.scrollIntoView({ block: 'center' }); requestAnimationFrame(() => requestAnimationFrame(done)); }));
    await date.click();
    await expect(page.locator('.rdp-weekday').first()).toHaveText(first);
    const accent = await page.locator('.rdp-root').evaluate((node) => getComputedStyle(node).getPropertyValue('--rdp-accent-color'));
    expect(accent.trim()).not.toBe('blue');
  });
}

test('dark rows share one divider colour', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
  await serve(page);
  await page.goto('/dashboard');
  await expect(page.getByText('Lunch', { exact: true }).filter({ visible: true })).toBeVisible();
  const colours = await page.locator('.divide-gray-100').filter({ visible: true }).evaluate((list) =>
    [...list.children].slice(0, -1).map((row) => getComputedStyle(row).borderBottomColor));
  expect(new Set(colours)).toEqual(new Set(['rgb(51, 65, 85)']));
});

for (const [path, names] of /** @type {[string, string[]][]} */ ([
  ['/login', ['Username or email', 'Password']],
  ['/register', ['Full name', 'Username', 'Email', 'Password', 'Confirm password']],
])) {
  test(`${path} names every field and button`, async ({ page }) => {
    await page.goto(path);
    for (const name of names) await expect(page.getByRole('textbox', { name, exact: true }).or(page.getByLabel(name, { exact: true }))).toHaveCount(1);
    const password = page.getByLabel('Password', { exact: true });
    await password.fill('secret words');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(password).toHaveAttribute('type', 'text');
    await expect(page.getByRole('button', { name: 'Hide password' })).toBeVisible();
  });
}

test('every dashboard control has a name', async ({ page }) => {
  await serve(page);
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Edit Lunch' }).filter({ visible: true }).click();
  await page.getByPlaceholder('Search description…').fill('lunch');
  const unnamed = await page.locator('main').locator('input, select, button, a').filter({ visible: true }).evaluateAll((nodes) => nodes
    .filter((node) => !node.getAttribute('aria-label') && !node.getAttribute('title') && !/\p{L}|\d/u.test(/** @type {HTMLElement} */ (node).innerText) && !/** @type {HTMLInputElement} */ (node).labels?.length)
    .map((node) => node.outerHTML.slice(0, 120)));
  expect(unnamed).toEqual([]);
});

test('messages are announced from a region that is always there', async ({ page }) => {
  await serve(page);
  await page.goto('/dashboard');
  await expect(page.locator('[data-toasts][role="status"]')).toHaveCount(1);
});

test('the page has a heading and the navigation marks where you are', async ({ page }) => {
  await serve(page);
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toHaveCount(1);
  await expect(page.locator('nav').filter({ visible: true }).locator('[aria-current="page"]')).toHaveText(/Dashboard|Home/);
});

test("today's summary counts the whole day", async ({ page }) => {
  await serve(page, { range: { income: 2000, expense: 515.5, transactions: [] } });
  await page.goto('/add');
  const card = page.getByRole('heading', { name: "Today's Summary" }).locator('..');
  await expect(card).toContainText('$515.50');
  await expect(card).toContainText('$1,484.50');
});

test('privacy and terms link a signed-in reader to the dashboard', async ({ page, isMobile }) => {
  const nav = page.getByRole('banner');
  const openMenu = async () => { if (isMobile) await nav.getByRole('button', { name: 'Menu' }).click(); };
  await page.goto('/privacy');
  await openMenu();
  await expect(nav.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await page.evaluate(() => localStorage.setItem('username', 'sam'));
  await page.goto('/terms');
  await openMenu();
  await expect(nav.getByRole('link', { name: 'Dashboard' })).toBeVisible();
});
