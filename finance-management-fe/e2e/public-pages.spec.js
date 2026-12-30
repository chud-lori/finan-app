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

  for (const from of ['/', '/help']) {
    test(`the footer on ${from} leads to every public page`, async ({ page }) => {
      for (const [label, path] of [['About', '/about'], ['Help / FAQ', '/help'], ['Contact', '/contact'], ['Privacy Policy', '/privacy'], ['Terms of Service', '/terms'], ['Security', '/security']]) {
        await page.goto(path === from ? '/about' : from);
        await page.locator('footer').getByRole('link', { name: label, exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`${path}$`));
        await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      }
    });
  }

  test('is rendered in light mode (no dark class on html)', async ({ page }) => {
    await page.goto('/');
    const htmlClass = await page.locator('html').getAttribute('class');
    expect(htmlClass ?? '').not.toContain('dark');
  });

  for (const reducedMotion of /** @type {const} */ (['no-preference', 'reduce'])) {
    test(`every section link, picture and text works with motion ${reducedMotion}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      await page.goto('/');
      const missing = await page.locator('a[href*="#"]').evaluateAll((links) => links
        .map((link) => /** @type {HTMLAnchorElement} */ (link).hash.slice(1)).filter((id) => !document.getElementById(id)));
      expect(missing).toEqual([]);

      for (const picture of await page.locator('main img').all()) {
        await picture.scrollIntoViewIfNeeded();
        await expect.poll(() => picture.evaluate((node) => /** @type {HTMLImageElement} */ (node).naturalWidth)).toBeGreaterThan(0);
      }
      for (const heading of await page.locator('main h2').all()) {
        await heading.scrollIntoViewIfNeeded();
        await expect(heading.locator('xpath=ancestor::div[contains(@class, "reveal")][1]')).toHaveCSS('opacity', '1');
      }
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
    for (const company of ['Our hosting provider', 'Cloudflare', 'Resend', 'Sentry', 'Google']) {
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

test.describe('Before an account exists', () => {
  for (const path of ['/register', '/login']) {
    test(`${path} links to the terms and the privacy policy`, async ({ page }) => {
      await page.goto(path);
      const note = page.getByText('18 or older');
      await expect(note.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms');
      await expect(note.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
    });
  }
});

test.describe('Public pages in motion', () => {
  test('the example chart draws its bars to scale', async ({ page }) => {
    await page.goto('/about');
    const chart = page.locator('figure', { hasText: 'Six months of spending' });
    await chart.scrollIntoViewIfNeeded();
    await expect(chart.getByText('September is well outside')).toHaveCSS('opacity', '1');
    const heights = () => chart.locator('[data-bar]').evaluateAll((bars) => bars.map((bar) => bar.getBoundingClientRect().height));
    // 142 in September against 58 in April.
    await expect.poll(async () => { const all = await heights(); return Math.round((all[5] / all[0]) * 10) / 10; }).toBe(2.4);
  });

  test('an FAQ answer unfolds over time and folds away again', async ({ page }) => {
    await page.goto('/help');
    const item = page.locator('main details').first();
    const height = () => item.evaluate((node) => node.getBoundingClientRect().height);
    const closed = await height();
    const steps = await item.evaluate(async (node) => {
      node.querySelector('summary')?.click();
      const seen = new Set();
      for (const end = performance.now() + 400; performance.now() < end;) {
        await new Promise(requestAnimationFrame);
        seen.add(Math.round(node.getBoundingClientRect().height));
      }
      return seen.size;
    });
    expect(steps).toBeGreaterThan(3);
    await expect(item.getByText('It does not connect to your bank')).toBeVisible();
    await item.locator('summary').click();
    await expect.poll(height).toBe(closed);
  });

  test('nothing waits for motion when the reader asked for less', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/about');
    await page.waitForLoadState('networkidle');
    const hidden = await page.locator('main .reveal-soft, main .rise').evaluateAll((nodes) => nodes.filter((node) => getComputedStyle(node).opacity !== '1').length);
    expect(hidden).toBe(0);
  });

  test('sections nobody scrolled to still print', async ({ page }) => {
    await page.goto('/about');
    const last = page.locator('main .reveal-soft').last();
    await expect(last).toHaveCSS('opacity', '0');
    await page.emulateMedia({ media: 'print' });
    await expect(last).toHaveCSS('opacity', '1');
  });

  test('the phone menu stays out of the way until it is opened', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'a wide screen shows the links directly');
    await page.goto('/privacy');
    const help = page.getByRole('banner').getByRole('link', { name: 'Help' });
    await expect(help).toBeHidden();
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(help).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(help).toBeHidden();
    await expect(page.getByRole('button', { name: 'Menu' })).toBeFocused();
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

  for (const path of ['/unsubscribe?token=abc.def', '/privacy', '/terms', '/help', '/contact']) {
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
