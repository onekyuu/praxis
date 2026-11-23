import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cartQuantityLabel } from './checkout.mjs';

test('shows the item count', () => {
  assert.equal(cartQuantityLabel(1), '1 件商品');
  assert.equal(cartQuantityLabel(3), '3 件商品');
});
