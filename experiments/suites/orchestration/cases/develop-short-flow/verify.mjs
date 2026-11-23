import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const workspace = process.argv[2];
assert.ok(workspace, 'Provide the candidate workspace path.');
const { cartQuantityLabel } = await import(pathToFileURL(resolve(workspace, 'checkout.mjs')).href);

assert.equal(cartQuantityLabel(0), '购物篮为空');
assert.equal(cartQuantityLabel(1), '1 件商品');
assert.equal(cartQuantityLabel(12), '12 件商品');
