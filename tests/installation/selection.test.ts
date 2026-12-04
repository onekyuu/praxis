import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import test from 'node:test';

import { selectResources } from '../../src/installation.js';

for (const client of ['codex', 'claude-code', 'pi'] as const) {
  test(`${client} selects exactly the two source skills and shared guidance`, () => {
    const result = selectResources({ client });
    assert.ok(result.ok);
    const { entries, resources } = result.value;
    assert.deepEqual(entries, ['source-guidance', 'source-review']);
    assert.deepEqual(
      resources.filter(({ kind }) => kind === 'skill').map(({ id }) => id),
      ['skill:source-guidance', 'skill:source-review'],
    );
    assert.deepEqual([...new Set(resources.map(({ kind }) => kind))].sort(), ['guidance', 'skill']);
  });
}

test('rejects unsupported clients', () => {
  const result = selectResources({
    // @ts-expect-error 模拟 JavaScript 调用传入不受支持的客户端。
    client: 'unknown-client',
  });

  assert.ok(!result.ok);
  assert.equal(result.error.code, 'UNKNOWN_CLIENT');
  assert.deepEqual(result.error.path, ['client']);
});

test('resolves Codex resources to real bundled files', () => {
  const projectRoot = new URL('../../../', import.meta.url);
  const result = selectResources({ client: 'codex' });

  assert.ok(result.ok);
  for (const { source } of result.value.resources) {
    assert.ok(statSync(new URL(source, projectRoot)).isFile(), source);
  }
});
