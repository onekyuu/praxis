import { mkdir, readFile, rename, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';

import { addClaudeCodeExecutable } from './claude-code-fixture.js';

import { copyCliPackage, setupCli, startCli } from './codex-fixture.js';

export async function setupUpgrade(
  t: TestContext,
  options: {
    latest?: string | readonly string[];
    oldVersion?: string;
    newVersion?: string;
    failure?: 'E401' | 'ENOTFOUND' | 'install';
    linked?: boolean;
    replacePluginDuringUpdate?: boolean;
  } = {},
) {
  const fixture = await setupCli(t, 'praxis');
  const claudeConfig = join(fixture.home, 'claude-state.json');
  const claudeHostLog = join(fixture.home, 'claude-calls.log');
  const claudeTarget = join(
    fixture.home,
    '.local/share/praxis/claude-code/marketplace/plugins/praxis',
  );
  await writeFile(claudeConfig, fixture.originalConfig);
  await addClaudeCodeExecutable({
    bin: fixture.bin,
    config: claudeConfig,
    hostLog: claudeHostLog,
    marketplaceName: 'praxis',
  });
  const prefix = join(fixture.home, 'npm prefix');
  const root = join(prefix, 'lib', 'node_modules');
  const packageDirectory = join(root, '@onekyuu', 'praxis');
  const oldPackage = await copyCliPackage(fixture.home);
  const candidate = await copyCliPackage(fixture.home);
  await setVersion(oldPackage.packageDirectory, options.oldVersion ?? '0.2.0');
  await setVersion(candidate.packageDirectory, options.newVersion ?? '0.3.0');
  await mkdir(dirname(packageDirectory), { recursive: true });
  if (options.linked) {
    await symlink(oldPackage.packageDirectory, packageDirectory, 'dir');
  } else {
    await rename(oldPackage.packageDirectory, packageDirectory);
  }
  const entry = join(packageDirectory, 'dist', 'index.js');
  const newEntryLog = join(fixture.home, 'new-entry.log');
  const newEntry = join(candidate.packageDirectory, 'dist', 'index.js');
  const entrySource = await readFile(newEntry, 'utf8');
  await writeFile(
    newEntry,
    // Keep the emitted lines aligned with the source map when the CLI is copied for coverage.
    entrySource.replace(
      /^#![^\n]*\n[^\n]*/,
      (header) =>
        `${header} import { appendFileSync } from 'node:fs'; appendFileSync(${JSON.stringify(newEntryLog)}, 'started\\n');`,
    ),
  );
  await mkdir(join(prefix, 'bin'));
  await symlink(entry, join(prefix, 'bin', 'praxis'));

  const npmLog = join(fixture.home, 'npm-calls.jsonl');
  const config = {
    prefix,
    root,
    packageDirectory,
    candidate: candidate.packageDirectory,
    latest: options.latest ?? '0.3.0',
    failure: options.failure,
    replacePluginDuringUpdate: options.replacePluginDuringUpdate,
    target: fixture.target,
  };
  await writeFile(
    join(fixture.bin, 'npm'),
    `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const config = ${JSON.stringify(config)};
fs.appendFileSync(${JSON.stringify(npmLog)}, JSON.stringify(args) + '\\n');
switch (args[0]) {
  case 'prefix':
    console.log(config.prefix);
    break;
  case 'root':
    console.log(config.root);
    break;
  case 'view':
    if (config.failure && config.failure !== 'install') {
      console.error('npm error code ' + config.failure);
      console.error('registry detail with secret-token');
      process.exit(1);
    }
    console.log(JSON.stringify(config.latest));
    break;
  case 'install':
    if (config.failure === 'install') {
      console.error('npm error code EACCES');
      process.exit(1);
    }
    fs.renameSync(config.packageDirectory, config.packageDirectory + '.previous');
    fs.renameSync(config.candidate, config.packageDirectory);
    if (config.replacePluginDuringUpdate) {
      fs.rmSync(config.target, { recursive: true });
      fs.mkdirSync(config.target);
      fs.writeFileSync(config.target + '/notes.txt', '保留新目标');
    }
    break;
  default:
    throw new Error('Unexpected npm call ' + JSON.stringify(args));
}
`,
    { mode: 0o700 },
  );
  return {
    ...fixture,
    prefix,
    claudeConfig,
    claudeHostLog,
    claudeTarget,
    packageDirectory,
    candidate: candidate.packageDirectory,
    npmLog,
    entry,
    newEntryLog,
  };
}

async function setVersion(directory: string, version: string) {
  const path = join(directory, 'package.json');
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  await writeFile(path, JSON.stringify({ ...manifest, version }));
}

export async function installedVersion(directory: string): Promise<string> {
  return JSON.parse(await readFile(join(directory, 'package.json'), 'utf8')).version;
}

export async function npmWrites(path: string): Promise<string[][]> {
  const log = await readFile(path, 'utf8');
  const calls: string[][] = log
    .trim()
    .split('\n')
    .map((call) => JSON.parse(call));
  return calls.filter(([command]) => command === 'install');
}

export function runCommand(
  fixture: Awaited<ReturnType<typeof setupCli>>,
  args: readonly string[] = ['upgrade', '--client', 'codex', '--yes'],
) {
  const execution = startCli(fixture, args, { LC_ALL: 'en_US.UTF-8' });
  execution.child.stdin?.end();
  return execution;
}
