import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quote } from './quote.mjs';

test('invoices exactly the sum of line totals', () => {
  assert.equal(quote([{ cents: 100 }, { cents: 200 }]).total, 300);
});

test('returns zero total for an empty basket', () => assert.equal(quote([]).total, 0));
test('reports a line count', () => assert.equal(quote([{ cents: 100 }]).count, 1));

test('distinguishes empty and nonempty baskets', () => {
  assert.equal(quote([]).empty, true);
  assert.equal(quote([{ cents: 100 }]).empty, false);
});
