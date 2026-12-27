// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

let currency;

test.beforeEach(async ({ page }) => {
  currency = 'USD';
  let loggedIn = false;
  await page.route(/\/api\//, (route) => {
    const { pathname } = new URL(route.request().url());
    if (/\/(login|google\/verify)$/.test(pathname)) loggedIn = true;
    if (pathname.endsWith('/logout')) loggedIn = false;
    const isAuthed = loggedIn || pathname.endsWith('/logout');
    const data = pathname.endsWith('/profile') ? { preferences: { currency, numberFormat: 'dot' } } : { user: { name: 'sam' } };
    return route.fulfill({
      status: isAuthed ? 200 : 401,
      headers: {
        'access-control-allow-origin': new URL(page.url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
      },
      json: { status: isAuthed ? 1 : 0, message: '', data },
    });
  });
  // Stands in for Google's script: its button signs in straight away.
  await page.route('https://accounts.google.com/gsi/client*', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `let done; window.google = { accounts: { id: {
      initialize: (options) => { done = options.callback; },
      renderButton: (parent) => {
        const button = document.createElement('button');
        button.textContent = 'Fake Google';
        button.onclick = () => done({ credential: 'x' });
        parent.replaceChildren(button);
      },
      prompt() {}, cancel() {},
    } } };`,
  }));
});

async function passwordLogin(page) {
  await page.locator('input[type="password"]').fill('password123');
  await page.locator('input').first().fill('sam');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/dashboard$/);
}

const amounts = (page) => page.getByRole('main');

test('the first screen after a password login uses the account currency', async ({ page }) => {
  await page.goto('/login');
  await passwordLogin(page);
  await expect(amounts(page)).toContainText('$0');
  await expect(amounts(page)).not.toContainText('Rp');
});

test('the first screen after a Google login uses the account currency', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Fake Google' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(amounts(page)).toContainText('$0');
});

test('the next account to log in gets its own currency', async ({ page, isMobile }) => {
  await page.goto('/login');
  await passwordLogin(page);
  await expect(amounts(page)).toContainText('$0');

  currency = 'EUR';
  if (isMobile) {
    await page.getByRole('link', { name: 'Profile' }).click();
  } else {
    await page.getByRole('button', { name: /sam/i }).click();
  }
  await page.getByRole('button', { name: /log ?out/i }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.waitForLoadState();
  await passwordLogin(page);
  await expect(amounts(page)).toContainText('€');
});
