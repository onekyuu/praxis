import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

// Output shapes and flags captured from Claude Code 2.1.332 in an isolated config root.
export async function addClaudeCodeExecutable(paths: {
  bin: string;
  config: string;
  hostLog: string;
  marketplaceName?: string;
}) {
  await writeFile(
    join(paths.bin, 'claude'),
    `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const marketplaceName = ${JSON.stringify(paths.marketplaceName ?? 'praxis-local')};
const config = ${JSON.stringify(paths.config)};
const log = ${JSON.stringify(paths.hostLog)};
fs.appendFileSync(log, args.join(' ') + '\\n');
const state = JSON.parse(fs.readFileSync(config, 'utf8'));
const marketplace = args[1] === 'marketplace';
const command = marketplace ? 'marketplace-' + args[2] : args[1];
const result = (outcome, message, extra = {}) => JSON.stringify({ command, outcome, message, ...extra });
const save = () => fs.writeFileSync(config, JSON.stringify(state) + '\\n');
const version = () => JSON.parse(fs.readFileSync(path.join(state.root, 'plugins/praxis/.claude-plugin/plugin.json'), 'utf8')).version;
if (args[0] === '--version') {
  console.log('2.1.332 (Claude Code)');
} else if (args.at(-1) === '--help') {
  console.log('Usage: claude ' + args.slice(0, -1).join(' ') + ' [options] <target>\\n  --scope <scope>\\n  --json\\n  --keep-data');
} else if (command === 'marketplace-list') {
  if (state.invalidMarketplaceList) { console.log('Not JSON'); process.exit(0); }
  console.log(JSON.stringify(state.root ? [{name:marketplaceName, source:'directory', path:state.root, installLocation:state.root}] : []));
} else if (command === 'list') {
  if (state.invalidPluginList) { console.log('Not JSON'); process.exit(0); }
  const installed = [...(state.otherPlugins || [])];
  if (state.root && state.installed !== false && state.enabled !== undefined) installed.push({
    id:'praxis@' + marketplaceName, scope:'user', enabled:state.enabled,
    version:state.hostVersion || version(), folderVersion:state.folderVersion || state.hostVersion || version(),
    readFromFolder:path.join(state.root, 'plugins/praxis'), installPath:'/isolated/cache/praxis',
  });
  console.log(JSON.stringify(installed));
} else {
  if (!args.includes('--json') || args[args.indexOf('--scope') + 1] !== 'user') throw new Error('Missing explicit user JSON command');
  const fail = (message) => { console.log(result('failed',message,{failureCode:'policy_denied'})); process.exit(1); };
  if (command === 'marketplace-add') {
    if (state.rejectRegistration) fail('Denied by policy');
    state.root = args[3];
  } else if (command === 'marketplace-remove') {
    delete state.root;
  } else if (command === 'install') {
    if (state.rejectPluginAdd) fail('Denied by policy');
    if (!state.deferPluginAdd) { state.installed = true; state.enabled = true; state.hostVersion = version(); }
  } else if (command === 'update') {
    if (state.rejectPluginUpdate) fail('Denied by policy');
    if (!state.deferPluginUpdate) state.hostVersion = version();
  } else if (command === 'enable') {
    if (state.rejectPluginEnable) fail('Denied by policy');
    if (!state.deferPluginEnable) state.enabled = true;
  } else if (command === 'uninstall') {
    if (state.rejectPluginUninstall) fail('Denied by policy');
    if (!state.deferPluginUninstall) { state.installed = false; delete state.enabled; }
  } else throw new Error('Unexpected command ' + args.join(' '));
  save();
  const extra = marketplace ? {marketplace:marketplaceName} : {pluginId:'praxis@' + marketplaceName,scope:'user'};
  console.log('Host progress');
  console.log(state.invalidWriteResult ? '{}' : result('ok','Completed',extra));
}
`,
    { mode: 0o700 },
  );
}

export async function setupClaudeCodeCli(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-claude-cli-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const home = await realpath(directory);
  const bin = join(home, 'bin');
  const config = join(home, 'claude-state.json');
  const originalConfig = '{"unrelated":"keep me"}\n';
  const marketplace = join(home, '.local/share/praxis/claude-code/marketplace-local');
  const target = join(marketplace, 'plugins/praxis');
  const hostLog = join(home, 'host-calls.log');
  await mkdir(bin);
  await writeFile(config, originalConfig);
  await addClaudeCodeExecutable({ bin, config, hostLog });
  const run = async (args: readonly string[]) => {
    const { stdout } = await execFileAsync(join(bin, 'claude'), [...args], { cwd: home });
    return stdout;
  };
  return {
    home,
    bin,
    config,
    originalConfig,
    marketplace,
    target,
    hostLog,
    run,
    entry: fileURLToPath(new URL('../../src/index.js', import.meta.url)),
  };
}
