// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');
const { readdirSync } = require('node:fs');
const { join } = require('node:path');
const { yearRecap } = require('../lib/recap/fixtures');

const APP = join(__dirname, '../app');
const FILES = readdirSync(APP, { recursive: true, encoding: 'utf8' }).filter(file => /(^|\/)page\.js$/.test(file));
/** @param {string} file */
const address = (file) => `/${file.replace(/\/?page\.js$/, '').replace(/\([^)]*\)\/?/, '').replace('[token]', 'test-token')}`;
const PATHS = FILES.map(address);
const LISTED = ['/', ...FILES.filter(file => file.startsWith('(public)')).map(address)];

/** Collects what either policy objects to, on every page this tab opens. @param {import('@playwright/test').Page} page */
async function watchPolicy(page) {
  /** @type {string[]} */
  const violations = [];
  await page.exposeFunction('reportViolation', (/** @type {string} */ text) => violations.push(text));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      /** @type {any} */ (window).reportViolation(`${location.pathname}: ${event.effectiveDirective} ${event.blockedURI}`);
    });
  });
  return violations;
}

/** @param {import('@playwright/test').Page} page */
async function mockApi(page) {
  await page.addInitScript(() => localStorage.setItem('username', 'sam'));
  await page.route(/\/api\//, (route) => {
    const { pathname } = new URL(route.request().url());
    let data = null;
    if (/\/(auth\/check|profile)$/.test(pathname)) data = { user: { name: 'sam' }, preferences: { currency: 'USD', numberFormat: 'dot' } };
    if (pathname.endsWith('/recap/year')) data = yearRecap();
    return route.fulfill({
      headers: {
        'access-control-allow-origin': new URL(route.request().frame().url()).origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-headers': 'content-type',
      },
      json: { status: 1, message: '', data },
    });
  });
}

/** Stands in for Google's script. It loads a style, an image and a frame the way the real one does. @param {import('@playwright/test').Page} page */
async function mockGoogle(page) {
  await page.route(/accounts\.google\.com/, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/gsi/style') return route.fulfill({ contentType: 'text/css', body: '' });
    if (pathname === '/gsi/button') return route.fulfill({ contentType: 'text/html', body: '<p>Continue with Google</p>' });
    return route.fulfill({
      contentType: 'text/javascript',
      body: `window.google = { accounts: { id: {
        initialize() {},
        renderButton(parent) {
          new Image().src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
          const style = document.createElement('link');
          style.rel = 'stylesheet';
          style.href = 'https://accounts.google.com/gsi/style';
          const frame = document.createElement('iframe');
          frame.src = 'https://accounts.google.com/gsi/button';
          parent.replaceChildren(style, frame);
        },
      } } };`,
    });
  });
}

test('no page asks for anything the content policy leaves out', async ({ page }) => {
  test.slow();
  const violations = await watchPolicy(page);
  await mockApi(page);
  await mockGoogle(page);
  expect(PATHS).toContain('/dashboard');
  for (const path of PATHS) {
    const reply = await page.goto(path);
    expect(reply?.headers()['x-powered-by'], path).toBeUndefined();
    expect(reply?.headers()['content-security-policy'], path).toContain("frame-ancestors 'none'");
    expect(reply?.headers()['content-security-policy-report-only'], path).toContain("default-src 'self'");
    await page.waitForLoadState('networkidle');
    if (path === '/login') await expect(page.frameLocator('iframe').getByText('Continue with Google')).toBeVisible();
  }
  expect(violations).toEqual([]);
});

test('search engines may list the public pages and nothing else', async ({ request }) => {
  expect(LISTED).toContain('/privacy');
  for (const path of PATHS) {
    const reply = await request.get(path);
    expect(reply.headers()['x-robots-tag'], path).toBe(LISTED.includes(path) ? undefined : 'noindex');
  }
  const map = await (await request.get('/sitemap.xml')).text();
  const listed = [...map.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) => new URL(url).pathname);
  expect(listed.sort()).toEqual([...LISTED].sort());
});

test('the year in review plays and makes its image and video under the policy', async ({ page }) => {
  test.slow();
  const violations = await watchPolicy(page);
  await mockApi(page);
  await page.goto('/recap');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const story = page.locator('[data-chapter]');
  await expect(story).toHaveAttribute('data-chapter', 'opening');
  while (await story.getAttribute('data-chapter') !== 'closing') {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(100);
  }
  const image = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save image' }).click();
  expect((await image).suggestedFilename()).toMatch(/\.png$/);

  // A browser without the encoder has no video button.
  const makeVideo = page.getByRole('button', { name: 'Save video' });
  if (await makeVideo.isVisible()) {
    const video = page.waitForEvent('download', { timeout: 60_000 });
    await makeVideo.click();
    await page.getByRole('button', { name: 'Without amounts' }).click();
    await video;
  }
  expect(violations).toEqual([]);
});

test('the test hears about a request outside the policy', async ({ page }) => {
  const violations = await watchPolicy(page);
  await page.route('https://example.com/**', route => route.fulfill({ body: '' }));
  await page.goto('/privacy');
  await page.evaluate(() => { new Image().src = 'https://example.com/pixel.png'; });
  await expect.poll(() => violations).toEqual(['/privacy: img-src https://example.com/pixel.png']);
});
