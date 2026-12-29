// @ts-check
// Every API call is answered here, so this runs without a backend or an account.
const { test, expect } = require('@playwright/test');
const { readFileSync } = require('node:fs');
const { yearRecap } = require('../lib/recap/fixtures');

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

// Few chapters, so that a whole video is made quickly.
const SHORT = { projects: [], netWorth: null, invested: null, goals: [], label: null };

const story = (page) => page.locator('[data-chapter]');
const expectChapter = (page, id, timeout = 5000) => expect(story(page)).toHaveAttribute('data-chapter', id, { timeout });

async function play(page, recap = yearRecap(), path = '/recap') {
  await mockApi(page, recap);
  await page.goto(path);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expectChapter(page, 'opening');
}

async function skipToEnding(page) {
  while (await story(page).getAttribute('data-chapter') !== 'closing') {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(100);
  }
  await expect(page.getByRole('button', { name: 'Save image' })).toBeVisible();
}

/** @param {Buffer} file */
function readBoxes(file, start = 0, end = file.length) {
  const boxes = [];
  for (let at = start; at < end;) {
    const size = file.readUInt32BE(at);
    boxes.push({ type: file.toString('latin1', at + 4, at + 8), start: at + 8, end: at + size });
    at += size;
  }
  return boxes;
}

// Reads the tracks out of an MP4 file: which codec, how many samples and how long.
/** @param {Buffer} file */
function readMovie(file) {
  const inside = (box, ...path) => path.reduce(
    (found, type) => readBoxes(file, found.start, found.end).find(b => b.type === type),
    box,
  );
  const top = readBoxes(file);
  const movie = top.find(b => b.type === 'moov');
  const tracks = readBoxes(file, movie.start, movie.end).filter(b => b.type === 'trak').map((track) => {
    const header = inside(track, 'mdia', 'mdhd');
    const table = inside(track, 'mdia', 'minf', 'stbl');
    const description = inside(table, 'stsd');
    const wide = file[header.start] === 1;
    const scale = file.readUInt32BE(header.start + (wide ? 20 : 12));
    const duration = wide ? Number(file.readBigUInt64BE(header.start + 24)) : file.readUInt32BE(header.start + 16);
    const entry = description.start + 8;
    const codec = file.toString('latin1', entry + 4, entry + 8);
    return {
      codec,
      seconds: duration / scale,
      samples: file.readUInt32BE(inside(table, 'stsz').start + 8),
      ...(codec === 'avc1' && { width: file.readUInt16BE(entry + 32), height: file.readUInt16BE(entry + 34) }),
    };
  });
  return { order: top.map(b => b.type), tracks };
}

test.describe('Year in review', () => {
  test('opens at full height', async ({ page }) => {
    await mockApi(page, yearRecap());
    await page.goto('/profile');
    await page.evaluate(() => {
      const seen = (window.recapHeights = []);
      const look = () => {
        const main = document.querySelector('main.fixed');
        if (main) seen.push(main.getBoundingClientRect().height);
        if (seen.length < 5) requestAnimationFrame(look);
      };
      look();
    });
    await page.locator('a[href^="/recap"]:visible').first().click();
    await expect.poll(() => page.evaluate(() => window.recapHeights.length)).toBe(5);
    const height = page.viewportSize()?.height;
    expect(await page.evaluate(() => window.recapHeights)).toEqual(Array(5).fill(height));
  });

  test('plays on its own and answers the keyboard', async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await play(page, yearRecap(), '/recap?from=profile');
    await expect(page.getByRole('group', { name: 'Your year in review, chapter 1 of 8' })).toBeFocused();
    await expectChapter(page, 'spending', 12000);

    await page.keyboard.press('Space');
    const paused = page.getByRole('group', { name: 'chapter 2 of 8, paused' });
    await expect(paused).toBeAttached();
    await page.keyboard.press('Space');
    await expect(paused).toHaveCount(0);
    await page.keyboard.press('m');
    await expect(page.getByRole('button', { name: 'Turn the sound on' })).toBeAttached();
    await page.keyboard.press('ArrowLeft');
    await expectChapter(page, 'opening');

    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/profile$/);
    expect(errors).toEqual([]);
  });

  test('waits for a guess and says how it went', async ({ page }) => {
    await play(page);
    await page.keyboard.press('ArrowRight');
    await expectChapter(page, 'spending');
    await page.keyboard.press('ArrowRight');
    await expectChapter(page, 'standout');
    const guess = page.getByRole('group', { name: 'Which month was it?' });
    await expect(guess.getByRole('button')).toHaveCount(3);
    await page.waitForTimeout(3000);
    await expectChapter(page, 'standout');
    await guess.getByRole('button', { name: 'June' }).click();
    await expect(page.getByText('You picked June, $4,650.')).toBeAttached();
    await expect(guess).toBeHidden();
    await expectChapter(page, 'projects', 12000);
  });

  test('taps move it, a hold pauses it, a resize keeps the place', async ({ page }) => {
    await play(page);
    const { width, height } = page.viewportSize();
    await page.mouse.click(width * 0.85, height * 0.6);
    await expectChapter(page, 'spending');
    await page.mouse.move(width / 2, height * 0.6);
    await page.mouse.down();
    await expect(page.getByRole('group', { name: /paused/ })).toBeAttached();
    await page.mouse.up();
    await expect(page.getByRole('group', { name: /paused/ })).toHaveCount(0);
    await page.setViewportSize({ width: height, height: width });
    await page.mouse.click(height / 2, width * 0.6);
    await expect(page.getByRole('group', { name: 'chapter 2 of 8, paused' })).toBeAttached();
    // The canvas redraws a moment after the window changes.
    await expect.poll(() => page.locator('main canvas').evaluate(el => Math.abs(el.width / el.height - innerWidth / innerHeight))).toBeLessThan(0.05);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight || getComputedStyle(document.documentElement).overflow === 'hidden')).toBe(true);
    await page.mouse.click(10, width * 0.6);
    await expectChapter(page, 'opening');
  });

  test('pauses when the tab is hidden', async ({ page }) => {
    await play(page);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(page.getByRole('group', { name: /paused/ })).toBeAttached();
  });

  test('reads as text', async ({ page }) => {
    await mockApi(page, yearRecap({ inProgress: true }));
    await page.goto('/recap');
    await page.getByRole('button', { name: 'Read as text' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Your 2026 so far' })).toBeVisible();
    await expect(page.getByText('It was March, $9,050.')).toBeVisible();
    await expect(page.getByText('Lisbon trip: $5,900 of a $6,500 budget, in 23 transactions.')).toBeVisible();
    await page.getByRole('button', { name: 'Back to the story' }).click();
    await expect(page.getByRole('button', { name: 'Read as text' })).toBeFocused();
  });

  test('moves only when asked under reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install();
    await play(page);
    await page.clock.runFor(9000);
    await expectChapter(page, 'opening');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expectChapter(page, 'standout');
    await page.keyboard.press('1');
    await expect(page.getByText('You knew.')).toBeAttached();
  });

  test('saves the image and leaves for the app', async ({ page }) => {
    await play(page);
    await skipToEnding(page);
    for (const button of await page.locator('main button:visible').all()) {
      const box = await button.boundingBox();
      if (box.width <= 1) continue;
      expect(Math.min(box.width, box.height), await button.innerText()).toBeGreaterThanOrEqual(44);
    }
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save image' }).click()]);
    expect(download.suggestedFilename()).toBe('my-2026.png');
    const image = readFileSync(await download.path());
    expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([1080, 1440]);
    await page.getByRole('button', { name: 'Watch again' }).click();
    await expectChapter(page, 'opening');
    await skipToEnding(page);
    await page.getByRole('button', { name: 'Back to the app' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test('makes a video on the device', async ({ page }, info) => {
    test.setTimeout(120_000);
    const sent = [];
    page.on('request', request => { if (request.method() !== 'GET') sent.push(request.url()); });
    // Keeps every word drawn on the video's own canvas.
    await page.addInitScript(() => {
      const words = window.videoWords = [];
      const { fillText } = CanvasRenderingContext2D.prototype;
      CanvasRenderingContext2D.prototype.fillText = function draw(text, ...rest) {
        if (this.canvas.width === 720 && this.canvas.height === 1280) words.push(text);
        return fillText.call(this, text, ...rest);
      };
    });
    const videoWords = () => page.evaluate(() => window.videoWords.join(' '));
    await play(page, yearRecap({ story: SHORT }));
    await skipToEnding(page);
    await page.getByRole('button', { name: 'Save video' }).click();
    const choices = page.getByRole('group', { name: 'Save video' }).getByRole('button');
    await expect(choices).toHaveText(['Without amounts', 'With amounts', 'Back']);
    await expect(choices.first()).toBeFocused();

    await choices.nth(1).click();
    await expect(page.getByText(/Making your video, \d+%/)).toBeVisible();
    await expect.poll(videoWords).toContain('$');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Save image' })).toBeVisible();

    await page.getByRole('button', { name: 'Save video' }).click();
    await page.evaluate(() => { window.videoWords.length = 0; });
    const started = Date.now();
    // The video saves itself, on a phone as well.
    const saving = page.waitForEvent('download', { timeout: 90_000 });
    await choices.first().click();
    const download = await saving;
    await expect(page.getByText('Your video is ready. Look for it in your downloads.')).toBeVisible();
    const took = (Date.now() - started) / 1000;
    expect(await videoWords()).toContain('28%');
    expect(await videoWords()).not.toContain('$');
    expect(download.suggestedFilename()).toBe('my-2026.mp4');
    const file = readFileSync(await download.path());
    const { order, tracks } = readMovie(file);
    const seconds = 38;
    expect(order.indexOf('moov')).toBeLessThan(order.indexOf('mdat'));
    expect(tracks[0]).toMatchObject({ codec: 'avc1', width: 720, height: 1280, samples: seconds * 30 });
    expect(tracks[0].seconds).toBeCloseTo(seconds, 1);
    expect(tracks[1].codec).toBe('mp4a');
    expect(Math.abs(tracks[1].seconds - seconds)).toBeLessThan(0.2);
    expect(sent).toEqual([]);
    info.annotations.push({ type: 'video', description: `${(file.length / 1e6).toFixed(1)} MB in ${took.toFixed(1)} s` });
  });

  test('opens the share sheet for the video on an iPhone', async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X)' });
      window.shared = [];
      navigator.canShare = () => true;
      navigator.share = async ({ files }) => { window.shared.push(files[0].name); };
    });
    let saved = 0;
    page.on('download', () => { saved += 1; });
    await play(page, yearRecap({ story: SHORT }));
    await skipToEnding(page);
    await page.getByRole('button', { name: 'Save video' }).click();
    await page.getByRole('button', { name: 'Without amounts' }).click();
    await page.getByRole('button', { name: 'Save or share' }).click({ timeout: 90_000 });
    expect(await page.evaluate(() => window.shared)).toEqual(['my-2026.mp4']);
    expect(saved).toBe(0);
  });

  test('makes the video without music when the sound encoder fails', async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => { AudioEncoder.prototype.encode = () => { throw new Error('broken'); }; });
    await play(page, yearRecap({ story: SHORT }));
    await skipToEnding(page);
    await page.getByRole('button', { name: 'Save video' }).click();
    await page.getByRole('button', { name: 'Without amounts' }).click();
    await expect(page.getByText('it has no sound')).toBeVisible({ timeout: 90_000 });
  });

  test('frees an encoder that stalled when the video is cancelled', async ({ page }) => {
    await page.addInitScript(() => {
      window.encoders = [];
      const Real = VideoEncoder;
      window.VideoEncoder = class extends Real {
        constructor(init) { super(init); window.encoders.push(this); }
        get encodeQueueSize() { return 99; }
        encode() {}
      };
    });
    await play(page, yearRecap({ story: SHORT }));
    await skipToEnding(page);
    await page.getByRole('button', { name: 'Save video' }).click();
    await page.getByRole('button', { name: 'Without amounts' }).click();
    const states = () => page.evaluate(() => window.encoders.map(encoder => encoder.state));
    await expect.poll(states).toContain('configured');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(states).not.toContain('configured');
  });

  test('a second tap on Share does not also save the image', async ({ page }) => {
    await page.addInitScript(() => {
      window.shares = 0;
      navigator.canShare = () => true;
      navigator.share = () => {
        window.shares += 1;
        return window.shares > 1 ? Promise.reject(new DOMException('busy', 'InvalidStateError')) : new Promise(() => {});
      };
    });
    await play(page);
    await skipToEnding(page);
    let saved = 0;
    page.on('download', () => { saved += 1; });
    await page.getByRole('button', { name: 'Share' }).dblclick();
    await expect.poll(() => page.evaluate(() => window.shares)).toBe(2);
    await page.waitForTimeout(500);
    expect(saved).toBe(0);
  });

  test('hides the video where it cannot be made', async ({ page }) => {
    await page.addInitScript(() => { delete window.VideoEncoder; });
    await play(page);
    await skipToEnding(page);
    await expect(page.getByRole('button', { name: 'Save video' })).toHaveCount(0);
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
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  });

  test('opening or dismissing the dashboard banner clears it until January', async ({ page }) => {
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
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();

    await page.clock.setFixedTime(new Date('2026-12-10T12:00:00'));
    await page.goto('/dashboard');
    await expect(banner).toBeVisible();
    const bars = await page.locator('.recap-bar').evaluateAll(els => els.map(el => el.offsetHeight));
    expect(bars.length).toBe(yearRecap().months.length);
    expect(Math.min(...bars)).toBeGreaterThan(0);
    await banner.click();
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await expectNoBanner();

    await page.clock.setFixedTime(new Date('2027-01-03T12:00:00'));
    await page.goto('/dashboard');
    await expect(banner).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss year in review' }).click();
    await expectNoBanner();
  });
});
