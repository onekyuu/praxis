import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeCsv } from '../src/shared/lib/csv.ts';

test('导出保留字段内的标点和换行', () => {
  assert.equal(
    encodeCsv([
      ['位置', '备注'],
      ['北,门', '桥"头\n二层'],
    ]),
    '"位置","备注"\r\n"北,门","桥""头\n二层"',
  );
});
