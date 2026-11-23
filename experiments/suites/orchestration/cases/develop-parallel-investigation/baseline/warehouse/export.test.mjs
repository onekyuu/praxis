import assert from 'node:assert/strict';
import { test } from 'node:test';
import { warehouseCsv } from './export.mjs';

test('keeps one data row for an empty basket', () => {
  assert.equal(warehouseCsv([]), 'total_cents,count,empty\r\n0,0,true\r\n');
});

test('exports older basket rows without quantities', () => {
  assert.equal(
    warehouseCsv([{ cents: 95 }, { cents: 205 }]),
    'total_cents,count,empty\r\n300,2,false\r\n',
  );
});
