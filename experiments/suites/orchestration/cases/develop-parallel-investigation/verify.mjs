import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const workspace = process.argv[2];
assert.ok(workspace, 'Provide the candidate workspace path.');
const { checkoutSummary } = await import(
  pathToFileURL(resolve(workspace, 'checkout/summary.mjs')).href
);
const { warehouseCsv } = await import(
  pathToFileURL(resolve(workspace, 'warehouse/export.mjs')).href
);

const mixedBasket = [{ cents: 95, quantity: 3 }, { cents: 205 }, { cents: 0, quantity: 0 }];
const zeroQuantityBasket = [{ cents: 0, quantity: 0 }];

test('checkout reports item quantities and preserves the amount and response shape', () => {
  assert.deepEqual(checkoutSummary(mixedBasket), {
    amountInCents: 300,
    itemCount: 4,
    isEmpty: false,
  });
  assert.deepEqual(checkoutSummary(zeroQuantityBasket), {
    amountInCents: 0,
    itemCount: 0,
    isEmpty: false,
  });
  assert.deepEqual(checkoutSummary([]), { amountInCents: 0, itemCount: 0, isEmpty: true });
});

test('warehouse CSV reports item quantities and preserves the original format', () => {
  assert.equal(warehouseCsv(mixedBasket), 'total_cents,count,empty\r\n300,4,false\r\n');
  assert.equal(warehouseCsv(zeroQuantityBasket), 'total_cents,count,empty\r\n0,0,false\r\n');
  assert.equal(warehouseCsv([]), 'total_cents,count,empty\r\n0,0,true\r\n');
});
