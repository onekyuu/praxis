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
        '--help',
      ],
      { cwd: directory, timeout: 5_000, env: { ...process.env, LC_ALL: 'en_US.UTF-8' } },
    );
    execution.child.stdin?.end();

    const { stdout, stderr } = await execution;
    assert.match(stdout, /Usage: praxis/);
    assert.equal(stderr, '');
    assert.equal(await readFile(selectionPath, 'utf8'), selection);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }

  await assert.rejects(access(directory), { code: 'ENOENT' });
});
