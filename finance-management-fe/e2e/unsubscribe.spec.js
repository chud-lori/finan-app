// @ts-check
const { test, expect } = require('@playwright/test');

/** @param {import('@playwright/test').Page} page @param {number} status */
async function open(page, status) {
  const calls = [];
  await page.route(/\/api\//, (route) => {
    const request = route.request();
    if (request.url().includes('/api/email/unsubscribe')) calls.push(`${request.method()} ${new URL(request.url()).search}`);
    return route.fulfill({
      status,
      headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true' },
      json: { status: status === 200 ? 1 : 0, message: 'x' },
    });
  });
  await page.goto('/unsubscribe?token=abc.def');
  return calls;
}

test.describe('Unsubscribe', () => {
  test('asks first, then unsubscribes with the token from the link', async ({ page }) => {
    const calls = await open(page, 200);
    await expect(page.getByRole('heading', { name: 'Stop news emails?' })).toBeVisible();
    expect(calls).toEqual([]);
    await page.getByRole('button', { name: 'Unsubscribe' }).click();
    await expect(page.getByRole('heading', { name: 'You are unsubscribed' })).toBeVisible();
    expect(calls).toEqual(['POST ?token=abc.def']);
  });

  test('says what to do when the link is not valid', async ({ page }) => {
    await open(page, 400);
    await page.getByRole('button', { name: 'Unsubscribe' }).click();
    await expect(page.getByText('This link is not valid.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Unsubscribe' })).toBeEnabled();
  });
});
