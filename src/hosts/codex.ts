import { execFile } from 'node:child_process';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import type { HostAction, Resource } from '../contracts.js';

const PLUGIN_NAME = 'praxis';
const PLUGIN_PATH = `plugins/${PLUGIN_NAME}`;
export const CODEX_MARKETPLACE_NAME = 'praxis-local';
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
        'The Codex marketplace praxis-local is registered from another or unverified source.',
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
      'Codex did not confirm the expected praxis-local marketplace and path.',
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
        'The local Codex marketplace praxis-local must be registered before installing praxis.',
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
  return join(homeDirectory, '.local', 'share', 'praxis', 'codex', 'marketplace');
}

export function resolveCodexPluginDirectory(marketplaceDirectory: string): string {
  return join(marketplaceDirectory, PLUGIN_PATH);
}

export class CodexPackageError extends Error {
  constructor(
    readonly code:
      | 'INVALID_PACKAGE_VERSION'
      | 'PACKAGE_RESOURCE_MISSING'
      | 'PACKAGE_RESOURCE_UNREADABLE'
      | 'INVALID_PLUGIN_REFERENCE',
    readonly detail: string,
    options?: ErrorOptions,
  ) {
    super(`${code}: ${detail}`, options);
    this.name = 'CodexPackageError';
  }
}

export async function readCodexPackageVersion(packageDirectory: string): Promise<string> {
  let packageJson: unknown;
  try {
    packageJson = JSON.parse(await readFile(join(packageDirectory, 'package.json'), 'utf8'));
  } catch (cause) {
    throw new CodexPackageError('INVALID_PACKAGE_VERSION', 'package.json', { cause });
  }
  if (
    typeof packageJson !== 'object' ||
    packageJson === null ||
    !('version' in packageJson) ||
    typeof packageJson.version !== 'string' ||
    packageJson.version.trim().length === 0
  ) {
    throw new CodexPackageError('INVALID_PACKAGE_VERSION', 'package.json');
  }
  return packageJson.version;
}

const GUIDANCE_DIRECTORY = join('references', 'guidance');
const PLUGIN_MANIFEST = 'plugin.json';
const MARKETPLACE_METADATA = join('.agents', 'plugins');

function resolveResourcePath(resource: Resource): string {
  if (resource.kind === 'skill') {
    return join('skills', resource.entry, 'SKILL.md');
  }
  if (resource.kind === 'workflow') {
    return join('references', 'workflows', basename(resource.source));
  }
  return join(GUIDANCE_DIRECTORY, `${resource.guidance}.md`);
}

function codexResourcePaths(resources: readonly Resource[]) {
  return [
    { source: 'content/guidance/README.md', destination: join(GUIDANCE_DIRECTORY, 'README.md') },
    ...resources.map((resource) => ({
      source: resource.source,
      destination: resolveResourcePath(resource),
    })),
  ];
}

export function codexPluginFiles(resources: readonly Resource[]): readonly string[] {
  return [PLUGIN_MANIFEST, ...codexResourcePaths(resources).map(({ destination }) => destination)];
}

export function resolveCodexMarketplaceManifest(marketplaceDirectory: string): string {
  return join(marketplaceDirectory, MARKETPLACE_METADATA, 'marketplace.json');
}

export async function inspectCodexMarketplace(
  marketplaceDirectory: string,
  manifestPath: string,
): Promise<'exclusive' | 'shared' | 'unverified'> {
  const json = await readFile(manifestPath, 'utf8');
  let manifest: unknown;
  try {
    manifest = JSON.parse(json);
  } catch {
    return 'unverified';
  }
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !('name' in manifest) ||
    manifest.name !== CODEX_MARKETPLACE_NAME ||
    !('plugins' in manifest) ||
    !Array.isArray(manifest.plugins)
  ) {
    return 'unverified';
  }
  const plugins: readonly unknown[] = manifest.plugins;
  const target = resolveCodexPluginDirectory(marketplaceDirectory);
  let ownsEntry = false;
  for (const plugin of plugins) {
    if (
      typeof plugin !== 'object' ||
      plugin === null ||
      !('name' in plugin) ||
      typeof plugin.name !== 'string' ||
      !('source' in plugin) ||
      typeof plugin.source !== 'object' ||
      plugin.source === null ||
      !('source' in plugin.source) ||
      typeof plugin.source.source !== 'string'
    ) {
      return 'unverified';
    }
    if (plugin.name === PLUGIN_NAME) {
      if (ownsEntry || !isLocalPluginSource(plugin.source, `./${PLUGIN_PATH}`)) {
        return 'unverified';
      }
      ownsEntry = true;
    } else if (plugin.source.source === 'local') {
      if (!('path' in plugin.source) || typeof plugin.source.path !== 'string') {
        return 'unverified';
      }
      const otherTarget = resolve(marketplaceDirectory, plugin.source.path);
      const resolvedTarget = await realpath(otherTarget).catch((error: unknown) => {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
          return otherTarget;
        }
        throw error;
      });
      if (pathsOverlap(resolvedTarget, target) || pathsOverlap(otherTarget, target)) {
        return 'unverified';
      }
    }
  }
  if (!ownsEntry) {
    return 'unverified';
  }
  return plugins.length === 1 ? 'exclusive' : 'shared';
}

function pathsOverlap(path: string, other: string): boolean {
  return path === other || path.startsWith(other + sep) || other.startsWith(path + sep);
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
  const version = await readCodexPackageVersion(packageDirectory);
  const documents = await readCodexPluginDocuments(resources, packageDirectory);

  // 生成入口仅接收待创建的来源目录，已发布目录由安装流程另行处理。
  await mkdir(marketplaceDirectory);
  for (const [destination, markdown] of documents) {
    const path = join(pluginDirectory, destination);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, markdown);
  }

  const manifest = {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    name: PLUGIN_NAME,
    version,
    description: '用于开发、缺陷修复和代码审查的工程规范。',
  };
  await writeFile(join(pluginDirectory, PLUGIN_MANIFEST), JSON.stringify(manifest, null, 2) + '\n');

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
  await mkdir(dirname(marketplaceManifest), { recursive: true });
  await writeFile(marketplaceManifest, JSON.stringify(marketplace, null, 2) + '\n');
  return version;
}

export async function validateCodexPackageResources(
  resources: readonly Resource[],
  packageDirectory: string,
): Promise<void> {
  await readCodexPluginDocuments(resources, packageDirectory);
}

async function readCodexPluginDocuments(resources: readonly Resource[], packageDirectory: string) {
  const destinations = new Map(
    codexResourcePaths(resources).map(({ source, destination }) => [
      resolve(packageDirectory, source),
      destination,
    ]),
  );
  const documents = new Map<string, string>();
  for (const [source, destination] of destinations) {
    let markdown: string;
    try {
      markdown = await readFile(source, 'utf8');
    } catch (cause) {
      const missing = cause instanceof Error && 'code' in cause && cause.code === 'ENOENT';
      throw new CodexPackageError(
        missing ? 'PACKAGE_RESOURCE_MISSING' : 'PACKAGE_RESOURCE_UNREADABLE',
        relative(packageDirectory, source),
        { cause },
      );
    }
    documents.set(
      destination,
      rewritePluginReferences(markdown, source, destination, destinations),
    );
  }
  return documents;
}

function rewritePluginReferences(
  markdown: string,
  source: string,
  destination: string,
  destinations: ReadonlyMap<string, string>,
): string {
  const sourceUrl = pathToFileURL(source);
  return markdown.replace(
    /(\]\(\s*)(?:<([^>]+)>|([^\s)]+))/g,
    (match, opening: string, bracketed: string | undefined, unbracketed: string) => {
      const link = bracketed ?? unbracketed;
      if (/^(?:https?:|mailto:|#)/i.test(link)) {
        return match;
      }

      const localPath = link.split(/[?#]/, 1)[0];
      const targetSource = sourcePathForReference(localPath, sourceUrl);
      const target = targetSource === undefined ? undefined : destinations.get(targetSource);
      if (target === undefined) {
        throw new CodexPackageError('INVALID_PLUGIN_REFERENCE', `${source}: ${link}`);
      }

      const rewritten =
        relative(dirname(destination), target).split(sep).join('/') + link.slice(localPath.length);
      return opening + (bracketed === undefined ? rewritten : `<${rewritten}>`);
    },
  );
}

function sourcePathForReference(path: string, sourceUrl: URL): string | undefined {
  if (path.startsWith('/') || /[:\\]/.test(path)) {
    return undefined;
  }
  try {
    return fileURLToPath(new URL(path, sourceUrl));
  } catch {
    return undefined;
  }
}
