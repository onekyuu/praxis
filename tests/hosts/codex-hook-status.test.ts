import assert from 'node:assert/strict';
import test from 'node:test';
import { codexHookState } from '../../src/hosts/codex-hook-status.js';

const command = 'node "${PLUGIN_ROOT}/hooks/codex.mjs"';
const definitions = {
  Stop: [{ hooks: [{ type: 'command', command }] }],
  PreToolUse: [{ matcher: '^apply_patch$', hooks: [{ type: 'command', command }] }],
};
const metadata = (eventName: string, trustStatus: string, enabled: boolean) => ({
  eventName,
  trustStatus,
  enabled,
  command: 'node "/cache/praxis/hooks/codex.mjs"',
  sourcePath: '/cache/praxis/hooks/hooks.json',
  handlerType: 'command',
  source: 'plugin',
  pluginId: 'praxis@praxis-local',
  matcher: eventName === 'preToolUse' ? '^apply_patch$' : null,
});
const status = (hooks: unknown[], errors: unknown[] = []) =>
  codexHookState(
    { data: [{ cwd: '/project', hooks, errors, warnings: [] }] },
    '/project',
    definitions,
  );

test('reports trust only for the complete active Codex plugin definition', () => {
  const pre = metadata('preToolUse', 'trusted', true);
  const stop = metadata('stop', 'trusted', true);
  assert.equal(status([stop, pre]), 'available');
  assert.equal(status([stop, { ...pre, trustStatus: 'modified' }]), 'pending-trust');
  assert.equal(status([stop, { ...pre, enabled: false, trustStatus: 'trusted' }]), 'disabled');
  assert.equal(status([stop]), 'unknown');
  assert.equal(status([stop, { ...pre, pluginId: 'other@praxis-local' }]), 'unknown');
  assert.equal(status([stop, { ...pre, command: 'old script' }]), 'unknown');
  assert.equal(status([stop, pre], [{ message: 'malformed definition' }]), 'unknown');
});
