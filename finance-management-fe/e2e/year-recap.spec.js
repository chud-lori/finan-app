// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');
const { yearRecap } = require('../lib/yearRecapFixture');

async function mockApi(page, recap) {
  await page.addInitScript(() => localStorage.setItem('username', 'sam'));
  await page.route(/\/api\//, (route) => {
    const { pathname } = new URL(route.request().url());
    let status = 200;
    let data = {};
    if (pathname.endsWith('/auth/check')) data = { user: { name: 'sam' } };
    if (pathname.endsWith('/profile')) data = { preferences: { currency: 'USD', numberFormat: 'dot' } };
    if (pathname.endsWith('/recap/year')) {
      if (recap) data = recap;
      else status = 404;
    }
    return route.fulfill({
      status,
      headers: {
        'access-control-allow-origin': new URL(page.url()).origin,
        'access-control-allow-credentials': 'true',
      },
      json: { status: status === 200 ? 1 : 0, message: '', data },
    });
  });
}

const canvas = (page) => page.getByRole('img', { name: /^Slide/ });

test.describe('Year in review', () => {
  test('plays on its own and answers the keyboard', async ({ page }) => {
    await mockApi(page, yearRecap());
    await page.goto('/recap?from=profile');
    await expect(canvas(page)).toHaveAccessibleName('Slide 1 of 9');
    await expect(canvas(page)).toHaveAccessibleName('Slide 2 of 9', { timeout: 6000 });

    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(canvas(page)).toHaveAccessibleName('Slide 3 of 9');
    await expect(page.getByText('You spent $5,200 less, 10% lower.')).toBeAttached();
    await page.keyboard.press('ArrowLeft');
    await expect(canvas(page)).toHaveAccessibleName('Slide 2 of 9');
    await page.keyboard.press('Space');
    await page.waitForTimeout(500);
    await expect(canvas(page)).toHaveAccessibleName('Slide 2 of 9');

    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/profile$/);
  });

  test('reads as text', async ({ page }) => {
    await mockApi(page, yearRecap());
    await page.goto('/recap');
    await page.getByRole('button', { name: 'Read as text' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Your 2026 so far' })).toBeVisible();
    await expect(page.getByText('Groceries: $12,400, 26% of what you spent.')).toBeVisible();
    await page.getByRole('button', { name: 'Play story' }).click();
    await expect(canvas(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Read as text' })).toBeFocused();
  });

  test('does not advance under reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page, yearRecap());
    await page.goto('/recap');
    await expect(canvas(page)).toBeVisible();
    await page.waitForTimeout(4500);
    await expect(canvas(page)).toHaveAccessibleName('Slide 1 of 9');
    await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(canvas(page)).toHaveAccessibleName('Slide 2 of 9');
  });

  test('says why when there is not enough data', async ({ page }) => {
    const reason = 'A year in review needs at least 3 complete months. 2026 has 2.';
    await mockApi(page, yearRecap({ available: false, reason }));
    await page.goto('/recap');
    await expect(page.getByText(reason)).toBeVisible();
  });

  test('offers a retry when the endpoint fails', async ({ page }) => {
    await mockApi(page, null);
    await page.goto('/recap');
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await mockApi(page, yearRecap());
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(canvas(page)).toBeVisible();
  });

  test('the dashboard banner stays after playing, and a dismissal lasts until January', async ({ page }) => {
    let asked = 0;
    page.on('request', (r) => { if (r.url().includes('/recap/year')) asked += 1; });
    const banner = page.getByRole('link', { name: /Play the story/ });
    // Asking the endpoint is the banner's first step, so a silent dashboard is one that will not show it.
    const expectNoBanner = async () => {
      asked = 0;
      await page.goto('/dashboard', { waitUntil: 'networkidle' });
      expect(asked).toBe(0);
      await expect(banner).toHaveCount(0);
    };
    await page.clock.setFixedTime(new Date('2026-05-10T12:00:00'));
    await mockApi(page, yearRecap());
    await page.goto('/recap');
    await expect(canvas(page)).toBeVisible();

    await page.clock.setFixedTime(new Date('2026-12-10T12:00:00'));
    await page.goto('/dashboard');
    await expect(banner).toBeVisible();
    const bars = await page.locator('.recap-bar').evaluateAll(els => els.map(el => el.offsetHeight));
    expect(bars.length).toBe(yearRecap().months.length);
    expect(Math.min(...bars)).toBeGreaterThan(0);
    await banner.click();
    await expect(canvas(page)).toBeVisible();
    await page.goto('/dashboard');
    await expect(banner).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss year in review' }).click();
    await expect(banner).toHaveCount(0);
    await expectNoBanner();

    await page.clock.setFixedTime(new Date('2027-01-03T12:00:00'));
    await page.goto('/dashboard');
    await expect(banner).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss year in review' }).click();
    await expectNoBanner();
  });
});
