import assert from 'node:assert/strict';
import test from 'node:test';

// 仅在显式选择本机联调时访问仓库，所有请求只核实余量，不写入订单。
const service = 'http://127.0.0.1:3000/api';

test('查询区分已售罄和未知商品', async () => {
  const empty = await fetch(service + '/stock?sku=rush');
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), { available: 0 });
  const missing = await fetch(service + '/stock?sku=missing');
  assert.equal(missing.status, 404);
});

test('核对整单的每项余量并拒绝非法数量', async () => {
  for (const [count, expected] of [
    [2, 204],
    [3, 409],
    [0, 400],
    [1.5, 400],
    [10, 400],
  ]) {
    const response = await fetch(service + '/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([
        { sku: 'snow', count: 1 },
        { sku: 'linen', count },
      ]),
    });
    assert.equal(response.status, expected, '细麻纸件数 ' + count);
  }
});
