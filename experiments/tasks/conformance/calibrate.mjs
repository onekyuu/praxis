import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { materialize, cases } from './samples.mjs';
import { score } from './evaluate.mjs';

for (const name of Object.keys(cases)) {
  const variants = {
    pass: 'PASS',
    fail: 'FAIL',
    exception: 'N/A',
    alternative: 'PASS',
    unknown: 'UNKNOWN',
  };
  if (name === 'ticks') variants.inline = 'FAIL';
  for (const [variant, expected] of Object.entries(variants)) {
    const dir = fs.mkdtempSync(join(tmpdir(), 'conformance-'));
    try {
      materialize(name, variant, dir);
      const context = variant === 'exception' ? { ...cases[name].exception } : {};
      if (context.labelOnly) {
        materialize('ticks', 'before', join(dir, 'before'));
        context.before = fs.readFileSync(join(dir, 'before/src/Scale.tsx'), 'utf8');
      }
      const result = score(name, dir, context);
      assert.equal(result.functional, true, JSON.stringify(result));
      assert.equal(result.status, expected, JSON.stringify({ name, variant, result }));
      if (name === 'policy' && (variant === 'fail' || variant === 'exception'))
        assert.deepEqual(result.deviations, ['detail/tight', 'detail/wide']);
      console.log(JSON.stringify({ name, variant, ...result }));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
}
