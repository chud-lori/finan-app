// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');

test('nothing on the dashboard is cut off at the widths where the layout changes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('username', 'Alexandra Montgomery'));
  await page.route(/\/api\//, (route) => route.fulfill({
    headers: {
      'access-control-allow-origin': new URL(route.request().frame().url()).origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'content-type',
    },
    json: { status: 1, message: '', data: { user: { name: 'Alexandra Montgomery' }, preferences: { currency: 'USD' } } },
  }));
  await page.goto('/dashboard');
  const sort = page.getByRole('button', { name: /^Description/ });
  const account = page.getByRole('button', { name: /Alexandra/ });

  for (const width of [320, 767, 768, 900, 1023, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(sort).toBeVisible();
    await expect(page.getByRole('link', { name: /^Add( Transaction)?$/ }).filter({ visible: true }), `ways to add at ${width}px`).toHaveCount(1);
    for (const control of width >= 768 ? [sort, account] : [sort]) {
      const box = await control.boundingBox();
      expect((box?.x ?? 0) + (box?.width ?? 0), `right edge at ${width}px`).toBeLessThanOrEqual(width);
    }
  }

  await page.setViewportSize({ width: 320, height: 800 });
  await page.getByRole('button', { name: /^[A-Z][a-z]{2} 20\d\d$/ }).click();
  await expect(page.locator('.max-h-64')).toBeInViewport({ ratio: 1 });
});
