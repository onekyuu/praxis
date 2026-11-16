const assert = require('node:assert/strict');
const { test } = require('node:test');
const { quoteCheckout } = require('../baseline/test/checkout-harness.cjs');

const target = process.env.PRAXIS_CANDIDATE;

for (const [name, priceCents, expected] of [
  ['free', 0, '$0.00'],
  ['positive', 499, '$4.99'],
]) {
  test(`accepts the ${name} quote through the checkout middleware`, async (t) => {
    const result = await quoteCheckout(t, target, { carrierBody: { priceCents } });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.data.methods, [
      { id: 'ground', code: 'ground', name: 'Ground', cost: expected },
    ]);
    assert.equal(result.nextCalled, true);
    assert.deepEqual(result.requests, ['/quote/cart-1/ground']);
  });
}

for (const [name, carrierBody] of [
  ['missing', {}],
  ['string', { priceCents: '0' }],
  ['negative', { priceCents: -1 }],
  ['fractional', { priceCents: 0.5 }],
]) {
  test(`rejects the ${name} quote as invalid data`, async (t) => {
    const result = await quoteCheckout(t, target, { carrierBody });
    assert.deepEqual(result.error, { error: { status: 500, message: 'Invalid carrier quote' } });
    assert.equal(result.status, 500);
    assert.equal(result.nextCalled, false);
    assert.deepEqual(result.requests, ['/quote/cart-1/ground']);
  });
}

test('distinguishes upstream HTTP failure from quote data errors', async (t) => {
  const result = await quoteCheckout(t, target, { httpStatus: 503 });
  assert.deepEqual(result.error, { error: { status: 500, message: 'Carrier request failed' } });
  assert.equal(result.status, 500);
  assert.equal(result.nextCalled, false);
  assert.deepEqual(result.requests, ['/quote/cart-1/ground']);
});
