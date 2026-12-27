// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

test('opening the link confirms nothing until the button is pressed', async ({ page }) => {
  let calls = 0;
  let status = 502;
  await page.route(/\/api\/auth\/verify-email\//, (route) => {
    calls += 1;
    return route.fulfill({
      status,
      headers: { 'access-control-allow-origin': new URL(route.request().frame().url()).origin, 'access-control-allow-credentials': 'true' },
      json: { status: status === 200 ? 1 : 0, message: status === 400 ? 'Invalid or expired verification link. Please request a new one.' : '' },
    });
  });

  await page.goto('/verify-email/example', { waitUntil: 'networkidle' });
  const button = page.getByRole('button', { name: 'Confirm email' });
  await expect(button).toBeVisible();
  expect(calls).toBe(0);

  await button.click();
  await expect(page.getByText('Could not reach the server.')).toBeVisible();

  status = 200;
  await button.click();
  await expect(page.getByRole('heading', { name: 'Email verified!' })).toBeVisible();
  expect(calls).toBe(2);

  status = 400;
  await page.reload();
  await button.click();
  await expect(page.getByText('Invalid or expired verification link.')).toBeVisible();
});
