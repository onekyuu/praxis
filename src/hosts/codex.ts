import { execFile } from 'node:child_process';
import { mkdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { marketplaceName, marketplaceDirectory } from '../distribution.js';
import { inspectMarketplace } from './marketplace.js';
import type { HostAction, Resource } from '../contracts.js';
import {
  readPackageVersion,
  PLUGIN_ICON,
  hookFiles,
  readPluginFiles,
  resourcePaths,
  writeManifest,
  writePluginFiles,
} from './plugin-content.js';

const PLUGIN_NAME = 'praxis';
const PLUGIN_PATH = `plugins/${PLUGIN_NAME}`;
export const CODEX_MARKETPLACE_NAME = marketplaceName;
const PLUGIN_ID = `${PLUGIN_NAME}@${CODEX_MARKETPLACE_NAME}`;
const execFileAsync = promisify(execFile);

type RunCodex = (args: readonly string[]) => Promise<string>;

async function runCodex(args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync('codex', args, { timeout: 30_000 });
  return stdout;
}

type CodexAction = 'list-sources' | 'list-plugins' | HostAction;
type CodexErrorCode =
  | 'SOURCE_CONFLICT'
  | 'INVALID_HOST_RESPONSE'
  | 'CODEX_UNAVAILABLE'
  | 'CODEX_CAPABILITY_UNAVAILABLE'
  | 'POLICY_DENIED'
  | 'CODEX_COMMAND_FAILED';

export class CodexHostError extends Error {
  constructor(
    readonly code: CodexErrorCode,
    readonly action: CodexAction,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'CodexHostError';
  }
}

async function runHostCommand(
  run: RunCodex,
  action: CodexAction,
  args: readonly string[],
): Promise<string> {
  try {
    return await run(args);
  } catch (cause) {
    if (cause instanceof Error && 'code' in cause && cause.code === 'ENOENT') {
      throw new CodexHostError('CODEX_UNAVAILABLE', action, 'Codex CLI was not found on PATH.', {
        cause,
      });
    }

    const stderr =
      cause instanceof Error && 'stderr' in cause && typeof cause.stderr === 'string'
        ? cause.stderr.trim()
        : '';
    const message = stderr || (cause instanceof Error ? cause.message : 'Codex command failed.');
    let code: CodexErrorCode = 'CODEX_COMMAND_FAILED';
    if (action === 'add-source' && /already added from a different source/i.test(stderr)) {
      code = 'SOURCE_CONFLICT';
    } else if (
      /(?:blocked|denied|disabled|disallowed|prohibited) by (?:[^\r\n]* )?policy\b|\bnot available for install\b/i.test(
        stderr,
      )
    ) {
      code = 'POLICY_DENIED';
    }
    throw new CodexHostError(code, action, message, { cause });
  }
}

function parseHostResponse(output: string, action: CodexAction): unknown {
  try {
    const response: unknown = JSON.parse(output);
    return response;
  } catch (cause) {
    throw new CodexHostError('INVALID_HOST_RESPONSE', action, 'Codex returned invalid JSON.', {
      cause,
    });
  }
}

function hasLocalMarketplace(output: string, marketplaceDirectory: string): boolean {
  const response = parseHostResponse(output, 'list-sources');
  if (
    typeof response !== 'object' ||
    response === null ||
    !('marketplaces' in response) ||
    !Array.isArray(response.marketplaces)
  ) {
    throw new CodexHostError(
      'INVALID_HOST_RESPONSE',
      'list-sources',
      'Codex marketplace list did not return a marketplace array.',
    );
  }

  const marketplaces: readonly unknown[] = response.marketplaces;
  let found = false;
  for (const marketplace of marketplaces) {
    if (
      typeof marketplace !== 'object' ||
      marketplace === null ||
      !('name' in marketplace) ||
      typeof marketplace.name !== 'string' ||
      !('root' in marketplace) ||
      typeof marketplace.root !== 'string'
    ) {
      throw new CodexHostError(
        'INVALID_HOST_RESPONSE',
        'list-sources',
        'Codex marketplace list contains an invalid entry.',
      );
    }
    if (marketplace.name !== CODEX_MARKETPLACE_NAME) {
      continue;
    }
    const source = 'marketplaceSource' in marketplace ? marketplace.marketplaceSource : undefined;
    if (
      found ||
      !isAbsolute(marketplace.root) ||
      resolve(marketplace.root) !== marketplaceDirectory ||
      typeof source !== 'object' ||
      source === null ||
      !('sourceType' in source) ||
      source.sourceType !== 'local' ||
      !('source' in source) ||
      typeof source.source !== 'string' ||
      !isAbsolute(source.source) ||
      resolve(source.source) !== marketplaceDirectory
    ) {
      throw new CodexHostError(
        'SOURCE_CONFLICT',
        'list-sources',
        'The requested Codex marketplace is registered from another or unverified source.',
      );
    }
    found = true;
  }
  return found;
}

const ADD_MARKETPLACE = ['plugin', 'marketplace', 'add'] as const;
const ADD_PLUGIN = ['plugin', 'add'] as const;
const PLUGIN_COMMANDS = {
  'install-plugin': [...ADD_PLUGIN, PLUGIN_ID],
  'refresh-plugin': [...ADD_PLUGIN, PLUGIN_ID],
  'uninstall-plugin': ['plugin', 'remove', PLUGIN_ID],
  'remove-source': ['plugin', 'marketplace', 'remove', CODEX_MARKETPLACE_NAME],
} satisfies Record<Exclude<HostAction, 'add-source'>, readonly string[]>;

export async function checkCodexInstallCommands(
  actions: readonly HostAction[],
  run: RunCodex = runCodex,
): Promise<void> {
  for (const action of actions) {
    if (action === 'uninstall-plugin' || action === 'remove-source') continue;
    const addsSource = action === 'add-source';
    const args = addsSource ? ADD_MARKETPLACE : ADD_PLUGIN;
    const command = 'codex ' + args.join(' ');
    const dependency = addsSource ? command + ' --json' : command;
    let help: string;
    try {
      help = await runHostCommand(run, action, [...args, '--help']);
    } catch (cause) {
      if (cause instanceof CodexHostError && cause.code === 'CODEX_COMMAND_FAILED') {
        throw new CodexHostError('CODEX_CAPABILITY_UNAVAILABLE', action, dependency, { cause });
      }
      throw cause;
    }
    const usage = help.split('\n').find((line) => line.startsWith('Usage: '));
    if (
      !(usage === 'Usage: ' + command || usage?.startsWith('Usage: ' + command + ' ')) ||
      (addsSource && !/^[ \t]+--json(?:[ \t]|$)/m.test(help))
    ) {
      throw new CodexHostError('CODEX_CAPABILITY_UNAVAILABLE', action, dependency);
    }
  }
}

async function addLocalMarketplace(run: RunCodex, root: string): Promise<void> {
  const action = 'add-source';
  const output = await runHostCommand(run, action, [...ADD_MARKETPLACE, root, '--json']);
  const response = parseHostResponse(output, action);
  if (
    typeof response !== 'object' ||
    response === null ||
    !('marketplaceName' in response) ||
    response.marketplaceName !== CODEX_MARKETPLACE_NAME ||
    !('installedRoot' in response) ||
    response.installedRoot !== root
  ) {
    throw new CodexHostError(
      'INVALID_HOST_RESPONSE',
      action,
      'Codex did not confirm the expected marketplace and path.',
    );
  }
}

export async function isCodexMarketplaceRegistered(
  marketplaceDirectory: string,
  run: RunCodex = runCodex,
): Promise<boolean> {
  const output = await runHostCommand(run, 'list-sources', [
    'plugin',
    'marketplace',
    'list',
    '--json',
  ]);
  return hasLocalMarketplace(output, marketplaceDirectory);
}

export async function isCodexPluginAttached(
  marketplaceDirectory: string,
  version: string,
  run?: RunCodex,
): Promise<boolean> {
  const plugin = await getCodexInstalledPlugin(marketplaceDirectory, run);
  return plugin !== null && plugin.enabled && plugin.version === version;
}

export async function getCodexInstalledPlugin(
  marketplaceDirectory: string,
  run: RunCodex = runCodex,
): Promise<{ readonly version: string; readonly enabled: boolean } | null> {
  const action = 'list-plugins';
  const output = await runHostCommand(run, action, [
    'plugin',
    'list',
    '--marketplace',
    CODEX_MARKETPLACE_NAME,
    '--json',
  ]);
  const response = parseHostResponse(output, action);
  if (
    typeof response !== 'object' ||
    response === null ||
    !('installed' in response) ||
    !Array.isArray(response.installed)
  ) {
    throw new CodexHostError(
      'INVALID_HOST_RESPONSE',
      action,
      'Codex plugin list did not return an installed plugin array.',
    );
  }

  const installed: readonly unknown[] = response.installed;
  const path = resolveCodexPluginDirectory(marketplaceDirectory);
  let plugin: { version: string; enabled: boolean } | null = null;
  for (const entry of installed) {
    if (
      typeof entry !== 'object' ||
      entry === null ||
      !('pluginId' in entry) ||
      typeof entry.pluginId !== 'string'
    ) {
      throw new CodexHostError(
        'INVALID_HOST_RESPONSE',
        action,
        'Codex plugin list contains an invalid entry.',
      );
    }
    if (entry.pluginId !== PLUGIN_ID) {
      continue;
    }
    if (
      plugin !== null ||
      !('version' in entry) ||
      typeof entry.version !== 'string' ||
      entry.version.length === 0 ||
      !('installed' in entry) ||
      entry.installed !== true ||
      !('enabled' in entry) ||
      typeof entry.enabled !== 'boolean' ||
      !('source' in entry) ||
      !isLocalPluginSource(entry.source, path)
    ) {
      throw new CodexHostError(
        'INVALID_HOST_RESPONSE',
        action,
        'Codex did not return a unique installed plugin from the expected source.',
      );
    }
    plugin = { version: entry.version, enabled: entry.enabled };
  }
  return plugin;
}

export async function applyCodexHostActions(
  marketplaceDirectory: string,
  actions: readonly HostAction[],
  run: RunCodex = runCodex,
  beforeAction?: (action: HostAction) => Promise<void>,
): Promise<void> {
  if (actions.length === 0) {
    return;
  }

  const absoluteDirectory = resolve(marketplaceDirectory);
  const root = await realpath(absoluteDirectory).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return absoluteDirectory;
    }
    throw error;
  });
  let hasSource = await isCodexMarketplaceRegistered(root, run);
  for (const action of actions) {
    if (action === 'add-source') {
      if (!hasSource) {
        await beforeAction?.(action);
        await addLocalMarketplace(run, root);
        hasSource = true;
      }
      continue;
    }
    if (!hasSource) {
      if (action === 'uninstall-plugin' || action === 'remove-source') {
        continue;
      }
      throw new CodexHostError(
        'SOURCE_CONFLICT',
        'list-sources',
        'The local Codex marketplace must be registered before installing praxis.',
      );
    }

    await beforeAction?.(action);
    await runHostCommand(run, action, PLUGIN_COMMANDS[action]);
    if (action === 'remove-source') {
      hasSource = false;
    }
  }
}

export function resolveCodexMarketplaceDirectory(homeDirectory = homedir()): string {
  return marketplaceDirectory(homeDirectory, 'codex');
}

export function resolveCodexPluginDirectory(marketplaceDirectory: string): string {
  return join(marketplaceDirectory, PLUGIN_PATH);
}

export {
  PluginPackageError as CodexPackageError,
  readPackageVersion as readCodexPackageVersion,
} from './plugin-content.js';

// Codex reads Skills but skips bundled hooks from the root Agent Plugins manifest in 0.171.
const PLUGIN_MANIFEST = '.codex-plugin/plugin.json';
const MARKETPLACE_METADATA = join('.agents', 'plugins');

export function codexPluginFiles(resources: readonly Resource[]): readonly string[] {
  return [
    PLUGIN_MANIFEST,
    PLUGIN_ICON,
    ...hookFiles('codex'),
    ...resourcePaths(resources).map(({ destination }) => destination),
  ];
}

export function resolveCodexMarketplaceManifest(marketplaceDirectory: string): string {
  return join(marketplaceDirectory, MARKETPLACE_METADATA, 'marketplace.json');
}

export function inspectCodexMarketplace(root: string, manifest: string) {
  return inspectMarketplace(root, manifest, 'codex');
}

function isLocalPluginSource(source: unknown, path: string): boolean {
  return (
    typeof source === 'object' &&
    source !== null &&
    'source' in source &&
    source.source === 'local' &&
    'path' in source &&
    source.path === path
  );
}

export async function generateCodexPlugin(
  resources: readonly Resource[],
  marketplaceDirectory: string,
  packageDirectory: string,
): Promise<string> {
  const pluginDirectory = resolveCodexPluginDirectory(marketplaceDirectory);
  const version = await readPackageVersion(packageDirectory);
  const files = await readPluginFiles('codex', resources, packageDirectory, version);

  // 生成入口仅接收待创建的来源目录，已发布目录由安装流程另行处理。
  await mkdir(marketplaceDirectory);
  await writePluginFiles(pluginDirectory, files);

  const manifest = {
    name: PLUGIN_NAME,
    version,
    description: '按项目规范指导源码写法、审查代码差异。',
    hooks: './hooks/hooks.json',
    interface: { composerIcon: `./${PLUGIN_ICON}`, logo: `./${PLUGIN_ICON}` },
  };
  await writeManifest(join(pluginDirectory, PLUGIN_MANIFEST), manifest);

  const marketplace = {
    name: CODEX_MARKETPLACE_NAME,
    plugins: [
      {
        name: PLUGIN_NAME,
        source: { source: 'local', path: `./${PLUGIN_PATH}` },
        policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
        category: 'Developer Tools',
      },
    ],
  };
  const marketplaceManifest = resolveCodexMarketplaceManifest(marketplaceDirectory);
  await writeManifest(marketplaceManifest, marketplace);
  return version;
}

export async function validateCodexPackageResources(
  resources: readonly Resource[],
  packageDirectory: string,
): Promise<void> {
  await readPluginFiles('codex', resources, packageDirectory);
}
