import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { plugin } from './source-plugin-fixture.js';

for (const client of ['codex', 'claude-code'] as const) {
  test(client + ' delivers a stateless request reminder from the installed plugin', async (t) => {
    const root = await plugin(t, client);
    const temporary = await mkdtemp(join(tmpdir(), 'praxis workspace $ '));
    t.after(() => rm(temporary, { recursive: true, force: true }));
    const cwd = join(temporary, "customer's project");
    await mkdir(cwd);
    const { hooks } = JSON.parse(await readFile(join(root, 'hooks/hooks.json'), 'utf8'));
    assert.deepEqual(Object.keys(hooks), ['UserPromptSubmit']);
    const [handler] = hooks.UserPromptSubmit[0].hooks;
    const result = spawnSync(handler.command, {
      shell: true,
      cwd,
      env: {
        ...process.env,
        [client === 'codex' ? 'PLUGIN_ROOT' : 'CLAUDE_PLUGIN_ROOT']: root,
        HOME: temporary,
      },
      input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', cwd, prompt: '调整菜单' }),
      encoding: 'utf8',
      timeout: 5000,
    });
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    const { additionalContext } = output.hookSpecificOutput;
    assert.deepEqual(output, {
      hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext },
    });
    for (const skill of ['source-guidance', 'source-review']) {
      assert.ok(additionalContext.includes(join(root, 'skills', skill, 'SKILL.md')));
    }
    assert.deepEqual(await readdir(cwd), []);
    assert.deepEqual(await readdir(temporary), ["customer's project"]);
  });
}
