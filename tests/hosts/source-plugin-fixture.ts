import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { selectResources } from '../../src/catalog.js';
import { generateClaudeCodePlugin } from '../../src/hosts/claude-code.js';
import { generateCodexPlugin } from '../../src/hosts/codex.js';

export const packageRoot = fileURLToPath(new URL('../../../', import.meta.url));
const generators = { codex: generateCodexPlugin, 'claude-code': generateClaudeCodePlugin };

export async function plugin(
  t: TestContext,
  client: keyof typeof generators,
  source = packageRoot,
) {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-rules-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const marketplace = join(directory, 'marketplace');
  const selected = selectResources({ client });
  assert.ok(selected.ok);
  await generators[client](selected.value.resources, marketplace, source);
  return join(marketplace, 'plugins/praxis');
}
