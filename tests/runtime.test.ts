import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

test('loads the compiled ESM entry from an isolated directory and cleans up', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-runtime-'));

  try {
    const selectionPath = join(directory, 'selection.json');
    const selection = '{"clients":["codex"]}\n';
    await writeFile(selectionPath, selection, 'utf8');
    assert.deepEqual(JSON.parse(await readFile(selectionPath, 'utf8')), { clients: ['codex'] });

    const execution = promisify(execFile)(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        'await import(process.argv[1]);',
        new URL('../src/index.js', import.meta.url).href,
      ],
      { cwd: directory, timeout: 5_000 },
    );
    execution.child.stdin?.end();

    // 当前交互入口将关闭的 stdin 视为取消，退出码为 130。
    await assert.rejects(execution, { code: 130, killed: false });
    assert.equal(await readFile(selectionPath, 'utf8'), selection);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }

  await assert.rejects(access(directory), { code: 'ENOENT' });
});
