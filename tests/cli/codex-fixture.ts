import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const ENTRY = fileURLToPath(new URL('../../src/index.js', import.meta.url));
const PACKAGE_DIRECTORY = fileURLToPath(new URL('../../../', import.meta.url));
const execFileAsync = promisify(execFile);

export interface CliLocale {
  readonly LC_ALL?: string;
  readonly LC_MESSAGES?: string;
  readonly LANG?: string;
}

export async function setupCli(
  t: TestContext,
  marketplaceName: 'praxis' | 'praxis-local' = 'praxis-local',
) {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-cli-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const home = await realpath(directory);
  const bin = join(home, 'bin');
  const config = join(home, '.codex', 'config.toml');
  const originalConfig = '{"unrelated":"keep me"}\n';
  const marketplace = join(
    home,
    '.local',
    'share',
    'praxis',
    'codex',
    marketplaceName === 'praxis' ? 'marketplace' : 'marketplace-local',
  );
  const target = join(marketplace, 'plugins', 'praxis');
  const hostLog = join(home, 'host-calls.log');
  await mkdir(bin);
  await mkdir(dirname(config));
  await writeFile(config, originalConfig);
  await writeFile(
    join(bin, 'codex'),
    `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const marketplaceName = ${JSON.stringify(marketplaceName)};
fs.appendFileSync(${JSON.stringify(hostLog)}, args.join(' ') + '\\n');
const config = ${JSON.stringify(config)};
const state = JSON.parse(fs.readFileSync(config, 'utf8'));
if (args.join(' ') === 'plugin marketplace add --help') {
  console.log('Usage: codex plugin marketplace add [OPTIONS] <SOURCE>\\n      --json');
} else if (args.join(' ') === 'plugin add --help') {
  if (state.removeResource && fs.existsSync(state.removeAfter)) {
    fs.rmSync(state.removeResource);
    delete state.removeResource;
    fs.writeFileSync(config, JSON.stringify(state) + '\\n');
  }
  console.log('Usage: codex plugin add [OPTIONS] <PLUGIN[@MARKETPLACE]>');
} else if (args[1] === 'marketplace' && args[2] === 'list') {
  if (state.invalidMarketplaceList) {
    console.log('Not JSON');
    process.exit(0);
  }
  console.log(JSON.stringify({ marketplaces: state.root ? [{
    name: marketplaceName, root: state.root, marketplaceSource: { sourceType: 'local', source: state.root },
  }] : [] }));
} else if (args[1] === 'list') {
  const installed = [];
  if (state.root && state.enabled) {
    const target = path.join(state.root, 'plugins', 'praxis');
    const { version } = JSON.parse(fs.readFileSync(path.join(target, 'plugin.json'), 'utf8'));
    installed.push({
      pluginId: 'praxis@' + marketplaceName, installed: true, enabled: true, version: state.hostVersion ?? version,
      source: { source: 'local', path: target },
    });
  }
  console.log(JSON.stringify({ installed }));
} else if (args[1] === 'marketplace' && args[2] === 'add') {
  if (state.rejectRegistration) {
    console.error('Denied by policy');
    process.exit(1);
  }
  state.root = args[3];
  fs.writeFileSync(config, JSON.stringify(state) + '\\n');
  console.log(JSON.stringify({ marketplaceName, installedRoot: state.root }));
} else if (args[1] === 'marketplace' && args[2] === 'remove') {
  delete state.root;
  fs.writeFileSync(config, JSON.stringify(state) + '\\n');
} else if (args[1] === 'add' || args[1] === 'remove') {
  if (args[1] === 'add' && state.rejectPluginAdd) {
    console.error('Denied by policy');
    process.exit(1);
  }
  if (args[1] === 'add' && state.deferPluginAdd) process.exit(0);
  state.enabled = args[1] === 'add';
  if (state.enabled) {
    state.hostVersion = JSON.parse(fs.readFileSync(path.join(state.root, 'plugins', 'praxis', 'plugin.json'), 'utf8')).version;
  }
  fs.writeFileSync(config, JSON.stringify(state) + '\\n');
} else {
  throw new Error('Unexpected command ' + args.join(' '));
}
`,
    { mode: 0o700 },
  );
  return { home, bin, config, originalConfig, marketplace, target, hostLog, entry: ENTRY };
}

export async function copyCliPackage(home: string) {
  const packageDirectory = await mkdtemp(join(home, 'package-'));
  await cp(join(PACKAGE_DIRECTORY, 'content'), join(packageDirectory, 'content'), {
    recursive: true,
  });
  await cp(join(PACKAGE_DIRECTORY, 'package.json'), join(packageDirectory, 'package.json'));
  await cp(join(PACKAGE_DIRECTORY, 'LICENSE'), join(packageDirectory, 'LICENSE'));
  await cp(dirname(ENTRY), join(packageDirectory, 'dist'), { recursive: true });
  await symlink(
    join(PACKAGE_DIRECTORY, 'node_modules'),
    join(packageDirectory, 'node_modules'),
    'dir',
  );
  return { packageDirectory, entry: join(packageDirectory, 'dist', 'index.js') };
}

export async function seedRoleModelFiles(home: string) {
  const files = [
    {
      path: join(home, '.local', 'share', 'praxis', 'role-models.json'),
      text: JSON.stringify({
        version: 1,
        clients: { codex: { review: [{ seat: 'primary', model: 'review-model' }] } },
      }),
    },
    {
      path: join(home, '.codex', 'agents', 'praxis-review.toml'),
      text: 'name = "praxis-review"\nmodel = "review-model"\n# Keep my comment\n',
    },
  ];
  const before = await Promise.all(
    files.map(async ({ path, text }) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, text);
      return { path, text, original: await stat(path) };
    }),
  );
  return async () => {
    for (const { path, text, original } of before) {
      assert.equal(await readFile(path, 'utf8'), text, path);
      const current = await stat(path);
      assert.deepEqual([current.ino, current.mtimeMs], [original.ino, original.mtimeMs], path);
    }
  };
}

export function startCli(
  fixture: Awaited<ReturnType<typeof setupCli>>,
  args: readonly string[],
  locale: CliLocale,
  nodeArgs: readonly string[] = [],
) {
  const { home, bin, entry } = fixture;
  return execFileAsync(process.execPath, [...nodeArgs, entry, ...args], {
    cwd: home,
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      CODEX_HOME: join(home, '.codex'),
      PATH: [bin, process.env.PATH].join(delimiter),
      LC_ALL: locale.LC_ALL,
      LC_MESSAGES: locale.LC_MESSAGES,
      LANG: locale.LANG,
    },
    timeout: 6_000,
  });
}
