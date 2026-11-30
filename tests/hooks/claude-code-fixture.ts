import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transact } from '../../src/hooks/store.js';
import type { Task } from '../../src/hooks/task-types.js';
import type { ClosedTask } from '../../src/hooks/store.js';

interface Output {
  decision?: string;
  reason?: string;
  systemMessage?: string;
  hookSpecificOutput?: {
    hookEventName: string;
    permissionDecision?: string;
    permissionDecisionReason?: string;
    additionalContext?: string;
  };
}

export async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'praxis-claude-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const workspace = join(dir, 'workspace'),
    stateDir = join(dir, 'state');
  await mkdir(join(workspace, 'src'), { recursive: true });
  await writeFile(join(workspace, 'src/main.ts'), 'export const answer = 1;\n');
  const host = {
    workspace,
    session: 'claude-code:session',
    root: 'prompt-1',
    turn: 'prompt-1',
    actor: 'main',
  };
  const input = {
    session_id: 'session',
    prompt_id: 'prompt-1',
    cwd: workspace,
    transcript_path: join(dir, 'transcript.jsonl'),
    permission_mode: 'default',
  };
  const edit = {
    tool_name: 'Edit',
    tool_use_id: 'call-1',
    tool_input: {
      file_path: join(workspace, 'src/main.ts'),
      old_string: 'answer = 1',
      new_string: 'answer = 2',
    },
  };
  async function hook(event: string, fields: Record<string, unknown> = {}): Promise<Output> {
    const script = fileURLToPath(new URL('../../src/hooks/claude-code.mjs', import.meta.url));
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [script], {
        cwd: workspace,
        env: { ...process.env, PRAXIS_STATE_DIR: stateDir },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let out = '',
        err = '';
      child.stdout.on('data', (chunk) => (out += chunk));
      child.stderr.on('data', (chunk) => (err += chunk));
      child.on('error', reject);
      child.on('close', (code) => {
        try {
          assert.equal(code, 0, err);
          resolve(JSON.parse(out) as Output);
        } catch (e) {
          reject(e);
        }
      });
      child.stdin.end(JSON.stringify({ ...input, hook_event_name: event, ...fields }));
    });
  }
  async function task(root = 'prompt-1') {
    const result = await transact<Task | ClosedTask, Task | ClosedTask | undefined>(
      host,
      { stateDir },
      (s) => s.tasks[root],
    );
    assert.ok(!result || !('status' in result));
    return result;
  }
  async function active(root = 'prompt-1') {
    const value = await task(root);
    assert.ok(value && !value.closed);
    return value;
  }
  return { workspace, stateDir, host, edit, hook, task, active };
}
