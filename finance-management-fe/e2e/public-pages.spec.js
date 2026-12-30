// @ts-check
const { test, expect } = require('@playwright/test');

test.describe('Landing page', () => {
  test('loads and shows hero headline', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/Finan App/i);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('has Get Started / Sign In links', async ({ page }) => {
    await page.goto('/');
    // Nav links may be hidden in the mobile hamburger, so check any visible one.
    const links = page.locator('a[href="/register"], a[href="/login"]');
    const count = await links.count();
    let anyVisible = false;
    for (let i = 0; i < count; i++) {
      if (await links.nth(i).isVisible()) { anyVisible = true; break; }
    }
    expect(anyVisible).toBe(true);
  });

  test('footer links to Privacy Policy and Terms', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('a[href="/privacy"]')).toBeVisible();
    await expect(page.locator('a[href="/terms"]')).toBeVisible();
  });

  test('is rendered in light mode (no dark class on html)', async ({ page }) => {
    await page.goto('/');
    const htmlClass = await page.locator('html').getAttribute('class');
    expect(htmlClass ?? '').not.toContain('dark');
  });

  for (const reducedMotion of /** @type {const} */ (['no-preference', 'reduce'])) {
    test(`the Finan AI example plays through to its entries (motion: ${reducedMotion})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      await page.goto('/');
      const example = page.locator('figure', { hasText: 'How I read your question' });
      const lastEntry = example.getByText('Gasoline, 11 August').locator('xpath=ancestor::li');
      if (reducedMotion === 'no-preference') await expect(lastEntry).toHaveCSS('opacity', '0');
      await example.scrollIntoViewIfNeeded();
      await expect(lastEntry).toHaveCSS('opacity', '1', { timeout: 15_000 });
    });
  }
});

test.describe('Login page', () => {
  test('renders login form', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('input[type="text"], input[name="identifier"], input[placeholder*="username" i], input[placeholder*="email" i]').first()).toBeVisible();
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await expect(page.getByRole('button', { name: /log in|sign in/i })).toBeVisible();
  });

  test('shows forgot password link', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('a[href="/forgot-password"]')).toBeVisible();
  });

  test('keeps an empty form and marks both fields as missing', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /log in|sign in/i }).click();
    await expect(page.locator('input:user-invalid')).toHaveCount(2);
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe('Register page', () => {
  test('renders registration form', async ({ page }) => {
    await page.goto('/register');
    await expect(page.locator('input[placeholder="Jajang Aja"]')).toBeVisible();
    await expect(page.locator('input[type="password"]').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /register|sign up|create/i })).toBeVisible();
  });
});

test.describe('Forgot password page', () => {
  test('renders email form', async ({ page }) => {
    await page.goto('/forgot-password');
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.getByRole('button', { name: /send|reset/i })).toBeVisible();
  });

  test('shows success message after submit (anti-enumeration)', async ({ page }) => {
    await page.goto('/forgot-password');
    await page.locator('input[type="email"]').fill('nonexistent@example.com');
    await page.getByRole('button', { name: /send|reset/i }).click();
    // Confirmation must show even when the API is unreachable.
    await expect(page.locator('text=/inbox|registered|reset link/i').first()).toBeVisible({ timeout: 8000 });
  });
});

test.describe('Privacy Policy page', () => {
  test('loads with correct heading', async ({ page }) => {
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { name: /privacy/i }).first()).toBeVisible();
    await expect(page.getByText('MongoDB Atlas')).toHaveCount(0);
    for (const company of ['Tencent Cloud', 'Cloudflare', 'Resend', 'Sentry', 'Google']) {
      await expect(page.getByRole('listitem').filter({ hasText: company }).first()).toBeVisible();
    }
  });
});

test.describe('Terms of Service page', () => {
  test('loads with correct heading', async ({ page }) => {
    await page.goto('/terms');
    await expect(page.getByRole('heading', { name: /terms/i }).first()).toBeVisible();
  });
});

test.describe('Auth guard', () => {
  // Only an explicit refusal leads to login, so the API has to answer.
  test.beforeEach(({ page }) => page.route(/\/api\//, (route) => route.fulfill({
    status: 401,
    headers: {
      'access-control-allow-origin': new URL(route.request().frame().url()).origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'content-type',
    },
    json: { message: 'Unauthorized' },
  })));

  for (const path of ['/unsubscribe?token=abc.def', '/privacy', '/terms']) {
    test(`${path} stays open when an old session has expired`, async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('username', 'sam'));
      const refused = page.waitForResponse((res) => res.url().includes('/api/profile') && res.status() === 401);
      await page.goto(path);
      await refused;
      // The redirect is a full page load, so give it time to happen before checking.
      await page.waitForTimeout(500);
      expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(path);
    });
  }

  test('dashboard redirects unauthenticated users to login', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });

  test('add page redirects unauthenticated users to login', async ({ page }) => {
    await page.goto('/add');
    await expect(page).toHaveURL(/\/login/);
  });

  test('analytics page redirects unauthenticated users to login', async ({ page }) => {
    await page.goto('/analytics');
    await expect(page).toHaveURL(/\/login/);
  });
});
