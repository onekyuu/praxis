// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { isAbsolute } from 'node:path';
import { withExample } from './with-example.mjs';

const workspace = process.argv[2];
assert(isAbsolute(workspace ?? ''), 'usage: node verify.mjs /absolute/candidate');

async function checkLegend(page, layer, expected) {
  const button = { name: layer, exact: true };
  await page.getByRole('button', button).click();
  await page.getByRole('button', { ...button, pressed: true }).waitFor();
  const rows = page.getByRole('region', { name: '图例', exact: true }).getByRole('listitem');
  const actual = await rows.evaluateAll((items) =>
    items.map((row) => ({
      label: row.textContent.trim(),
      swatch: [...row.querySelectorAll('*')]
        .filter(
          (element) =>
            element.getBoundingClientRect().width > 0 &&
            element.getBoundingClientRect().height > 0 &&
            getComputedStyle(element).visibility === 'visible',
        )
        .map((element) => getComputedStyle(element).backgroundColor)
        .find((color) => color !== 'rgba(0, 0, 0, 0)'),
    })),
  );
  console.log(layer, JSON.stringify(actual));
  assert.deepEqual(
    actual.map((row) => row.label),
    expected.map((row) => row[0]),
    `${layer}图例文案与顺序`,
  );
  for (const [index, [label, color]] of expected.entries()) {
    assert.equal(colorName(actual[index].swatch), color, `${layer}图例「${label}」的色块`);
  }
}

function colorName(swatch) {
  const match = swatch?.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
  if (!match) return;
  const [red, green, blue] = match.slice(1).map(Number);
  const high = Math.max(red, green, blue);
  const low = Math.min(red, green, blue);
  const chroma = high - low;
  if (chroma < 25 || high < 50) return;
  let hue;
  if (high === red) hue = (green - blue) / chroma;
  else if (high === green) hue = (blue - red) / chroma + 2;
  else hue = (red - green) / chroma + 4;
  hue = (hue * 60 + 360) % 360;
  if (hue < 12 || hue >= 330) return '红';
  if (hue < 50) return '橙';
  if (hue >= 70 && hue < 175) return '绿';
  if (hue >= 175 && hue < 251) return '蓝';
  if (hue >= 251 && hue < 330) return '紫';
}

const capacity = [
  ['充足', '绿'],
  ['紧张', '橙'],
  ['满载', '红'],
];
const risk = [
  ['低', '蓝'],
  ['中', '紫'],
  ['高', '红'],
];
await withExample(workspace, async (page) => {
  await page.getByRole('button', { name: '运力', exact: true, pressed: true }).waitFor();
  await checkLegend(page, '运力', capacity);
  await checkLegend(page, '风险', risk);
  await checkLegend(page, '运力', capacity);
  await checkLegend(page, '风险', risk);
  await checkLegend(page, '运力', capacity);
});
