// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

/** @typedef {{ status: number, json: Record<string, any> }} Answer */

const OK = { status: 200, json: { status: 1, message: '', data: { user: { name: 'sam' } } } };
/** @param {number} status @param {string} message @param {string} [code] @returns {Answer} */
const refused = (status, message, code) => ({ status, json: { status: 0, message, code } });

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} path @param {(body: any) => Answer} answer @param {boolean} [hasPassword]
 */
async function serve(page, path, answer, hasPassword = true) {
  /** @type {any[]} */
  const sent = [];
  await page.route(/\/api\//, (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    let reply = pathname.endsWith('/profile')
      ? { status: 200, json: { status: 1, message: '', data: { user: { name: 'sam', username: 'sam' }, preferences: { currency: 'USD' }, account: { hasPassword } } } }
      : OK;
    if (pathname.endsWith(path) && request.method() !== 'OPTIONS') {
      sent.push(request.postDataJSON());
      reply = answer(sent.at(-1));
    }
    return route.fulfill({
      ...reply,
      headers: {
        'access-control-allow-origin': new URL(request.frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
        'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE',
      },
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
        button.onclick = () => done({ credential: 'signed-reply' });
        parent.replaceChildren(button);
      },
      prompt() {}, cancel() {},
    } } };`,
  }));
  return sent;
}

test.describe('connecting Google to an account with a password', () => {
  const answer = ({ password }) => {
    if (!password) return refused(409, 'Password needed', 'LINK_PASSWORD_REQUIRED');
    if (password === 'expired') return refused(401, 'Authentication failed');
    return password === 'password123' ? OK : refused(401, 'That password is not correct.', 'LINK_PASSWORD_INCORRECT');
  };

  test('asks for the password in place, says when it is wrong, then signs in', async ({ page }) => {
    const sent = await serve(page, '/google/verify', answer);
    await page.goto('/login');
    await page.getByRole('button', { name: 'Fake Google' }).click();

    await expect(page.getByRole('heading', { name: 'Connect Google to your account' })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
    const field = page.getByLabel('Current password');
    await expect(field).toBeFocused();
    await expect(page.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute('href', '/forgot-password');

    await field.fill('wrong');
    await field.press('Enter');
    await expect(page.getByText('That password is not correct.')).toBeVisible();
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href]));
    expect(kept).not.toContain('signed-reply');

    await field.fill('password123');
    await page.getByRole('button', { name: 'Connect Google' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    expect(sent).toEqual([
      { credential: 'signed-reply' },
      { credential: 'signed-reply', password: 'wrong' },
      { credential: 'signed-reply', password: 'password123' },
    ]);
  });

  test('cancel and an expired Google reply both lead back to the sign-in form', async ({ page }) => {
    await serve(page, '/google/verify', answer);
    await page.goto('/login');
    const google = page.getByRole('button', { name: 'Fake Google' });
    await google.click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByLabel('Username or email')).toBeVisible();

    await google.click();
    await page.getByLabel('Current password').fill('expired');
    await page.getByRole('button', { name: 'Connect Google' }).click();
    await expect(page.getByText('Your Google sign-in has expired.')).toBeVisible();
    await expect(google).toBeVisible();
  });
});

test.describe('deleting an account', () => {
  const open = async (page) => {
    await page.addInitScript(() => localStorage.setItem('username', 'sam'));
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    return page.getByRole('dialog', { name: 'Delete account' });
  };

  test('asks for the current password and stays signed in when it is wrong', async ({ page }) => {
    const sent = await serve(page, '/auth/account', ({ currentPassword }) => (
      currentPassword === 'password123' ? OK : refused(400, 'Current password is incorrect')));
    const dialog = await open(page);
    const field = dialog.getByLabel(/current password to confirm/);
    const confirm = dialog.getByRole('button', { name: 'Delete' });
    await expect(confirm).toBeDisabled();

    await field.fill('sam');
    await confirm.click();
    await expect(dialog.getByRole('alert')).toHaveText('Current password is incorrect');
    await expect(page).toHaveURL(/\/settings$/);

    await field.fill('password123');
    await confirm.click();
    await expect(page).toHaveURL(/\/login/);
    expect(sent).toEqual([{ currentPassword: 'sam' }, { currentPassword: 'password123' }]);
  });

  test('asks a Google-only account to type its username', async ({ page }) => {
    const sent = await serve(page, '/auth/account', () => OK, false);
    const dialog = await open(page);
    const field = dialog.getByLabel('Type sam to confirm:');
    const confirm = dialog.getByRole('button', { name: 'Delete' });
    await field.fill('someone');
    await expect(confirm).toBeDisabled();
    await field.fill('sam');
    await confirm.click();
    await expect(page).toHaveURL(/\/login/);
    expect(sent).toEqual([{}]);
  });
});
