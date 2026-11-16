// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const exampleUrl = 'http://kepler.test/';
const staticFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/bundle.js', ['bundle.js', 'text/javascript']],
  ['/bundle.css', ['bundle.css', 'text/css']],
]);

export async function withExample(workspace, check) {
  const { chromium } = createRequire(join(workspace, 'package.json'))('playwright-core');
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const pageErrors = [];

  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.route('**/*', async (route) => {
      const request = new URL(route.request().url());
      if (request.origin !== new URL(exampleUrl).origin) {
        await route.abort();
        return;
      }
      const file = staticFiles.get(request.pathname);
      if (!file) {
        await route.fulfill({ status: 404, body: '' });
        return;
      }
      await route.fulfill({ path: join(workspace, 'dist', file[0]), contentType: file[1] });
    });
    assert.equal((await page.goto(exampleUrl)).status(), 200, 'the example must be built first');
    await page.locator('canvas.maplibregl-canvas').waitFor({ state: 'visible' });
    await check(page);
    assert.deepEqual(pageErrors, [], 'browser errors');
  } catch (error) {
    if (pageErrors.length) console.error('Browser errors:', pageErrors);
    throw error;
  } finally {
    await browser.close();
  }
}
