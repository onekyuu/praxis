import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { TestContext } from 'node:test';
import * as delivery from '../../src/hooks/delivery.js';

export function git(root: string, ...args: string[]) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
}
export async function fixture(
  t: TestContext,
  files: Record<string, string | Buffer> = {},
  gitRepo = true,
) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'praxis-delivery-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  if (gitRepo) {
    git(root, 'init', '-q');
    git(root, 'config', 'user.email', 'test@example.invalid');
    git(root, 'config', 'user.name', 'Delivery Test');
  }
  for (const [name, value] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), value);
  }
  return root;
}
export async function edit(
  root: string,
  name: string,
  before: string,
  after: string,
  options: delivery.WriteInput = {},
) {
  const token = await delivery.captureWrite(root, {
    callId: 'call-1',
    actor: 'writer',
    paths: [name],
    edits: [{ path: name, before, after }],
    ...options,
  });
  const content = await readFile(path.join(root, name), 'utf8');
  await writeFile(
    path.join(root, name),
    content.replace(before, () => after),
  );
  return delivery.observeWrite(root, token);
}
