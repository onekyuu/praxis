import { chromium, expect } from '@playwright/test';
import { createServer } from 'vite';

const vite = await createServer({
  server: { host: '127.0.0.1' }
});
try {
  await vite.listen();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (error) => console.error(error));
    await page.route('**/api/order/so/**', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ json: { actions: { GET: {} } } });
        return;
      }
      const params = new URL(route.request().url()).searchParams;
      const orders = [
        { pk: 101, reference: 'SMOKE-PENDING', status: 10 },
        { pk: 102, reference: 'SMOKE-COMPLETE', status: 30 }
      ];
      const results = orders.filter(({ status }) =>
        (!params.has('status') || params.get('status') === String(status)) &&
        (params.get('outstanding') !== 'true' || status === 10)
      );
      await route.fulfill({ json: { count: results.length, results } });
    });
    const url = `http://127.0.0.1:${vite.httpServer.address().port}/pilot/sales.html`;
    await page.goto(url);
    const pending = page.getByRole('cell', { name: 'SMOKE-PENDING' });
    const complete = page.getByRole('cell', { name: 'SMOKE-COMPLETE' });
    await expect(pending).toBeVisible();
    await expect(complete).toHaveCount(0);

    await page.getByLabel('table-select-filters').click();
    await page.getByRole('button', { name: 'Clear Filters' }).click();
    await page.getByLabel('filter-drawer-close').click();
    await expect(complete).toBeVisible();

    await page.getByLabel('table-select-filters').click();
    await page.getByRole('button', { name: 'Add Filter' }).click();
    await page.getByPlaceholder('Select filter', { exact: true }).click();
    await page.getByRole('option', { name: /^status$/i }).click();
    await page.getByPlaceholder('Select filter value').click();
    await page.getByRole('option', { name: 'Pending' }).click();
    await page.getByLabel('filter-drawer-close').click();
    await expect(pending).toBeVisible();
    await expect(complete).toHaveCount(0);
    console.log('PASS existing sales-order table behavior: default, clear, and explicit status filters');
  } finally {
    await browser.close();
  }
} finally {
  await vite.close();
}
