import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkoutSummary } from './summary.mjs';

test('returns the checkout response for an empty basket', () => {
  assert.deepEqual(checkoutSummary([]), { amountInCents: 0, itemCount: 0, isEmpty: true });
});

test('accepts older basket rows without quantities', () => {
  assert.deepEqual(checkoutSummary([{ cents: 95 }, { cents: 205 }]), {
    amountInCents: 300,
    itemCount: 2,
    isEmpty: false,
  });
});
