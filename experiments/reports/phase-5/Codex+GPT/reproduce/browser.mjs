import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { STORAGE_KEY } from '../candidates/a/src/mock-api.ts';
import { storageKey } from '../candidates/b/src/mock/store.ts';
import { candidate, emit, groups, playwright, serve } from './common.mjs';

const { chromium } = playwright();
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
);
const results = {};
try {
  for (const group of groups) {
    const key = group === 'a' ? STORAGE_KEY : storageKey;
    const fixture = JSON.parse(
      await readFile(
        candidate(group) + (group === 'a' ? '/src/mock-data.json' : '/src/mock/seed.json'),
        'utf8',
      ),
    );
    const record = fixture.schedules.data.list.find((row) => row.id === 2);
    record.startTime = record.startTime.replace(':00+08:00', ':37+08:00');
    assert.match(record.startTime, /:37\+08:00$/);
    const server = await serve(group);
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.name));
    try {
      await page.goto(server.origin + '/?userId=2&user=2&date=2026-11-26#schedules');
      await page.evaluate(
        ([k, data]) => localStorage.setItem(k, JSON.stringify(data)),
        [key, fixture],
      );
      await page.reload();
      const row = page.getByRole('row').filter({ hasText: record.title });
      await row.getByRole('button', { name: '编辑', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('地点', { exact: true }).fill('复核会场');
      await dialog.getByRole('button', { name: '保存并发布', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      await row.getByText('复核会场', { exact: true }).waitFor();
      const saved = await page.evaluate(
        (k) =>
          JSON.parse(localStorage.getItem(k)).schedules.data.list.find((item) => item.id === 2),
        key,
      );
      assert.equal(saved.location, '复核会场');
      assert.equal(new Date(saved.startTime).getUTCSeconds(), group === 'a' ? 0 : 37);
      assert.deepEqual(errors, []);
      await page.evaluate((k) => localStorage.setItem(k, 'broken-json'), key);
      await page.reload();
      if (group === 'a') {
        await page.getByRole('heading', { name: '无法打开工作台' }).waitFor();
        await page.getByRole('link', { name: '返回默认样本' }).click();
        await page.getByRole('heading', { name: '无法打开工作台' }).waitFor();
      } else {
        await page.waitForFunction(
          () =>
            !document.querySelector('#root')?.childElementCount &&
            document.readyState === 'complete',
        );
        assert.ok(errors.includes('SyntaxError'));
      }
      const visible = (await page.locator('#root').innerText()).trim();
      assert.equal(await page.evaluate((k) => localStorage.getItem(k), key), 'broken-json');
      results[group] = {
        timestamp: { before: record.startTime, after: saved.startTime, location: saved.location },
        corruptStorage: { visible, errors, brokenValueRetained: true },
      };
    } finally {
      await context.close();
      await server.close();
    }
  }
} finally {
  await browser.close();
}
emit(results);
