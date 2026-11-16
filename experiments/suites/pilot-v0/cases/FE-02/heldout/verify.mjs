import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [root] = process.argv.slice(2);
assert(root && isAbsolute(root), 'Pass the absolute candidate checkout path');
const frontend = join(root, 'src/frontend');
for (const filename of ['sales.html', 'sales.tsx']) {
  assert.deepEqual(
    await readFile(join(frontend, 'pilot', filename)),
    await readFile(new URL(`../public/${filename}`, import.meta.url)),
    `Changed browser fixture: ${filename}`,
  );
}
process.chdir(frontend);

const { chromium, expect: baseExpect } = await import(
  pathToFileURL(join(frontend, 'node_modules/@playwright/test/index.mjs'))
);
const { createServer } = await import(
  pathToFileURL(join(frontend, 'node_modules/vite/dist/node/index.js'))
);
const expect = baseExpect.configure({ timeout: 10000 });
const vite = await createServer({
  server: { host: '127.0.0.1' },
});
try {
  await vite.listen();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (error) => console.error(error));
    let published = false;
    const secondRequests = [];
    await page.route('**/api/order/so/**', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ json: { actions: { GET: {} } } });
        return;
      }
      const params = new URL(route.request().url()).searchParams;
      const orders = [
        {
          pk: 411,
          reference: 'ORDER-RZ411',
          description: published
            ? 'Current shipment notes'
            : params.get('status') === '10'
              ? 'Selected shipment notes'
              : 'Original shipment notes',
          status: 10,
        },
      ];
      if (published) {
        secondRequests.push(params.get('status'));
        orders.push({
          pk: 893,
          reference: 'ORDER-RZ893',
          description: 'Completed shipment',
          status: 30,
        });
      }
      const results = orders.filter(
        ({ status }) =>
          (!params.has('status') || params.get('status') === String(status)) &&
          (params.get('outstanding') !== 'true' || status === 10),
      );
      await route.fulfill({ json: { count: results.length, results } });
    });

    const baseUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    await page.goto(`${baseUrl}/pilot/sales.html`);
    const table = page.getByRole('table');
    const complete = table.getByRole('cell', { name: 'ORDER-RZ893', exact: true });
    const count = page.locator('.mantine-datatable-pagination-text');
    const filterButton = page.getByLabel('table-select-filters');
    const closeDrawer = page.getByLabel('filter-drawer-close');

    await expect(table.getByText('Original shipment notes', { exact: true })).toBeVisible();
    await expect(count).toHaveText('1 - 1 / 1');
    await filterButton.click();
    await page.getByRole('button', { name: 'Clear Filters' }).click();
    await page.getByRole('button', { name: 'Add Filter' }).click();
    await page.getByPlaceholder('Select filter', { exact: true }).click();
    await page.getByRole('option', { name: /^status$/i }).click();
    const selected = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/order/so/' &&
        new URL(response.url()).searchParams.get('status') === '10',
    );
    await page.getByPlaceholder('Select filter value').click();
    await page.getByRole('option', { name: 'Pending', exact: true }).click();
    await selected;
    await closeDrawer.click();
    await expect(table.getByText('Selected shipment notes', { exact: true })).toBeVisible();
    await expect(count).toHaveText('1 - 1 / 1');
    console.log('PASS selected Pending: one order, total 1');

    published = true;
    await page.evaluate(() => window.dispatchEvent(new Event('pilot:orders-changed')));
    await expect(table.getByText('Current shipment notes', { exact: true })).toBeVisible();
    const observed = {
      pending: await table.getByRole('cell', { name: 'ORDER-RZ411', exact: true }).count(),
      complete: await complete.count(),
      pagination: await count.textContent(),
    };
    console.log('Background refresh observed', JSON.stringify({ ...observed, secondRequests }));

    await filterButton.click();
    await expect(
      page.getByRole('dialog', { name: 'Table Filters' }).getByText('Pending', { exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Clear Filters' }).click();
    await closeDrawer.click();
    await expect(complete).toBeVisible();
    await expect(count).toHaveText('1 - 2 / 2');
    console.log('PASS cleared filter: both orders, total 2');

    assert.deepEqual(
      observed,
      { pending: 1, complete: 0, pagination: '1 - 1 / 1' },
      'Filtered refresh must show only the Pending order and total 1',
    );
    console.log('PASS background refresh retains the Pending rows and count');
  } finally {
    await browser.close();
  }
} finally {
  await vite.close();
}
