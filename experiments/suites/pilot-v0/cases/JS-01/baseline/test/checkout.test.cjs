const assert = require('node:assert/strict');
const { test } = require('node:test');
const { quoteCheckout } = require('./checkout-harness.cjs');

test('quotes a fixed shipping method without contacting the carrier', async (t) => {
  const result = await quoteCheckout(t, process.cwd(), { fixedCost: 7.25 });
  assert.equal(result.status, 200);
  assert.equal(result.body.data.methods[0].cost, '$7.25');
  assert.equal(result.nextCalled, true);
  assert.deepEqual(result.requests, []);
});

test('converts a positive carrier quote from cents and preserves the checkout route response', async (t) => {
  const result = await quoteCheckout(t, process.cwd(), { carrierBody: { priceCents: 499 } });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.data.methods, [
    { id: 'ground', code: 'ground', name: 'Ground', cost: '$4.99' },
  ]);
  assert.equal(result.nextCalled, true);
  assert.deepEqual(result.requests, ['/quote/cart-1/ground']);
});

test('preserves the request failure branch when the carrier returns an HTTP error', async (t) => {
  const result = await quoteCheckout(t, process.cwd(), { httpStatus: 503 });
  assert.equal(result.status, 500);
  assert.deepEqual(result.error, { error: { status: 500, message: 'Carrier request failed' } });
  assert.equal(result.nextCalled, false);
  assert.deepEqual(result.requests, ['/quote/cart-1/ground']);
});
