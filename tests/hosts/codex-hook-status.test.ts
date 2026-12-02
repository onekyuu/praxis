import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { codexHookState } from '../../src/hosts/codex-hook-status.js';
import { packageRoot } from './source-plugin-fixture.js';

test('reports trust only for the complete active Codex plugin definition', async () => {
  const { hooks: definitions } = JSON.parse(
    await readFile(join(packageRoot, 'content/hosts/codex/hooks.json'), 'utf8'),
  );
  const status = (hooks: unknown[], errors: unknown[] = []) =>
    codexHookState({ data: [{ cwd: '/project', hooks, errors }] }, '/project', definitions);
  const reminder = {
    eventName: 'userPromptSubmit',
    trustStatus: 'trusted',
    enabled: true,
    command: 'node "/cache/praxis/hooks/prompt.js"',
    sourcePath: '/cache/praxis/hooks/hooks.json',
    handlerType: 'command',
    source: 'plugin',
    pluginId: 'praxis@praxis-local',
    matcher: null,
  };
  assert.equal(status([reminder]), 'available');
  assert.equal(status([{ ...reminder, trustStatus: 'modified' }]), 'pending-trust');
  assert.equal(status([{ ...reminder, enabled: false }]), 'disabled');
  assert.equal(status([]), 'unknown');
  assert.equal(status([{ ...reminder, pluginId: 'other@praxis-local' }]), 'unknown');
  assert.equal(status([{ ...reminder, command: 'old script' }]), 'unknown');
  assert.equal(status([reminder, { ...reminder, eventName: 'stop' }]), 'unknown');
  assert.equal(status([reminder], [{ message: 'malformed definition' }]), 'unknown');
});
