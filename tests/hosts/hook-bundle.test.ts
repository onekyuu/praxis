import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { selectResources } from '../../src/catalog.js';
import { generateCodexPlugin, codexPluginFiles } from '../../src/hosts/codex.js';
import { generateClaudeCodePlugin, claudeCodePluginFiles } from '../../src/hosts/claude-code.js';

for (const client of ['codex', 'claude-code'] as const) {
  test(
    client + ' installs runnable hook commands independent of the project directory',
    async (t) => {
      const cwd = await mkdtemp(join(tmpdir(), 'praxis bundle $ '));
      t.after(() => rm(cwd, { recursive: true, force: true }));
      const marketplace = join(cwd, 'local marketplace');
      const selected = selectResources({ client });
      assert.ok(selected.ok);
      const codex = client === 'codex';
      const generate = codex ? generateCodexPlugin : generateClaudeCodePlugin;
      await generate(
        selected.value.resources,
        marketplace,
        fileURLToPath(new URL('../../../', import.meta.url)),
      );
      const plugin = join(marketplace, 'plugins/praxis');
      const files = (codex ? codexPluginFiles : claudeCodePluginFiles)(selected.value.resources);
      for (const file of [
        'hooks/hooks.json',
        'hooks/record.mjs',
        'hooks/' + client + '.mjs',
        'hooks/events.js',
        'hooks/package.json',
      ]) {
        assert.ok(files.includes(file), file);
        await readFile(join(plugin, file));
      }
      const { hooks } = JSON.parse(await readFile(join(plugin, 'hooks/hooks.json'), 'utf8'));
      for (const name of [
        'UserPromptSubmit',
        'PreToolUse',
        'PostToolUse',
        'Stop',
        ...(codex ? ['Interrupt'] : ['SubagentStart', 'SubagentStop']),
      ])
        assert.ok(hooks[name], name);
      for (const name of ['PreToolUse', 'PostToolUse']) {
        const matcher = new RegExp(hooks[name][0].matcher);
        for (const tool of codex ? ['apply_patch'] : ['Edit', 'Write'])
          assert.ok(matcher.test(tool));
        for (const tool of ['Bash', 'mcp__other__Edit']) assert.ok(!matcher.test(tool));
      }
      const workspace = join(cwd, "customer's project");
      await mkdir(workspace);
      const env = {
        ...process.env,
        [codex ? 'PLUGIN_ROOT' : 'CLAUDE_PLUGIN_ROOT']: plugin,
        PRAXIS_STATE_DIR: join(cwd, 'state'),
      };
      function run(command: string, payload: object) {
        const result = spawnSync(command, {
          shell: true,
          cwd: workspace,
          encoding: 'utf8',
          timeout: 5000,
          input: JSON.stringify(payload),
          env,
        });
        assert.equal(result.status, 0, result.stderr);
        return JSON.parse(result.stdout);
      }
      const submission = run(hooks.UserPromptSubmit[0].hooks[0].command, {
        hook_event_name: 'UserPromptSubmit',
        cwd: workspace,
        session_id: 'bundle',
        turn_id: 'turn',
        prompt_id: 'prompt',
        prompt: 'Fix index.ts',
      });
      const body = 'Use the project formatter.';
      const recorded = run(submission.hookSpecificOutput.additionalContext, {
        type: 'guidance',
        module: '.',
        rules: [
          {
            section: 'W03',
            version: 'test',
            digest: createHash('sha256').update(body).digest('hex'),
            body,
            project: 'formatter config',
          },
        ],
      });
      assert.equal(recorded.status, 'registered');
      assert.equal(recorded.delivered, true);
      assert.ok(!run(hooks.Stop[0].hooks[0].command, { hook_event_name: 'Stop' }).decision);
    },
  );
}
