// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withExample } from './with-example.mjs';

test('loads the map and switches the visible Kepler.gl layer in both directions', async () => {
  await withExample(process.cwd(), async (page) => {
    const capacity = page.getByRole('button', { name: '运力', exact: true });
    const risk = page.getByRole('button', { name: '风险', exact: true });

    await page.getByRole('button', { name: '运力', exact: true, pressed: true }).waitFor();
    assert.equal(await risk.getAttribute('aria-pressed'), 'false');
    await risk.click();
    await page.getByRole('button', { name: '风险', exact: true, pressed: true }).waitFor();
    assert.equal(await capacity.getAttribute('aria-pressed'), 'false');
    await capacity.click();
    await page.getByRole('button', { name: '运力', exact: true, pressed: true }).waitFor();
    assert.equal(await risk.getAttribute('aria-pressed'), 'false');
  });
});
