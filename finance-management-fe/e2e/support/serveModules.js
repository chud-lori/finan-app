// @ts-check
const { readFile } = require('node:fs/promises');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const ORIGIN = 'http://recap.test';
const TYPES = { '.js': 'text/javascript', '.woff2': 'font/woff2' };

// Serves the drawing modules to a blank page straight from disk, so the frames need no build and no server.
/** @param {import('@playwright/test').Page} page */
exports.openModules = async (page) => {
  await page.route(`${ORIGIN}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><style>body{margin:0}</style>' });
    const name = pathname.startsWith('/fonts/') ? path.join('public', pathname) : pathname;
    const file = path.join(ROOT, path.extname(name) ? name : `${name}.js`);
    const type = TYPES[/** @type {keyof typeof TYPES} */ (path.extname(file))];
    return route.fulfill({ contentType: type, body: await readFile(file) });
  });
  await page.goto(`${ORIGIN}/`);
};
