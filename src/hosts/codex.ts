import { execFile } from 'node:child_process';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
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

type CodexAction = 'list-sources' | HostAction;
type CodexErrorCode =
  | 'SOURCE_CONFLICT'
  | 'INVALID_HOST_RESPONSE'
  | 'CODEX_UNAVAILABLE'
  | 'POLICY_DENIED'
  | 'CODEX_COMMAND_FAILED';

class CodexHostError extends Error {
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

const PLUGIN_COMMANDS = {
  'install-plugin': ['plugin', 'add', PLUGIN_ID],
  'refresh-plugin': ['plugin', 'add', PLUGIN_ID],
  'uninstall-plugin': ['plugin', 'remove', PLUGIN_ID],
  'remove-source': ['plugin', 'marketplace', 'remove', CODEX_MARKETPLACE_NAME],
} satisfies Record<Exclude<HostAction, 'add-source'>, readonly string[]>;

async function addLocalMarketplace(run: RunCodex, root: string): Promise<void> {
  const action = 'add-source';
  const output = await runHostCommand(run, action, [
    'plugin',
    'marketplace',
    'add',
    root,
    '--json',
  ]);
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

export async function applyCodexHostActions(
  marketplaceDirectory: string,
  actions: readonly HostAction[],
  run: RunCodex = runCodex,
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

export async function generateCodexPlugin(
  resources: readonly Resource[],
  marketplaceDirectory: string,
  packageDirectory: string,
): Promise<string> {
  const pluginDirectory = resolveCodexPluginDirectory(marketplaceDirectory);
  const guidanceDirectory = join(pluginDirectory, 'references', 'guidance');
  const packageJson: unknown = JSON.parse(
    await readFile(join(packageDirectory, 'package.json'), 'utf8'),
  );
  if (
    typeof packageJson !== 'object' ||
    packageJson === null ||
    !('version' in packageJson) ||
    typeof packageJson.version !== 'string' ||
    packageJson.version.length === 0
  ) {
    throw new Error('npm 包的 package.json 缺少有效的 version。');
  }
  const index = await readFile(join(packageDirectory, 'content', 'guidance', 'README.md'), 'utf8');
  const documents = new Map([[join(guidanceDirectory, 'README.md'), index]]);

  for (const resource of resources) {
    const markdown = await readFile(join(packageDirectory, resource.source), 'utf8');
    if (resource.kind === 'skill') {
      documents.set(
        join(pluginDirectory, 'skills', resource.entry, 'SKILL.md'),
        markdown.replaceAll('](../../guidance/', '](../../references/guidance/'),
      );
    } else {
      documents.set(join(guidanceDirectory, `${resource.guidance}.md`), markdown);
    }
  }

  validatePluginReferences(documents);

  // 生成入口仅接收待创建的来源目录，已发布目录由安装流程另行处理。
  await mkdir(marketplaceDirectory);
  for (const [path, markdown] of documents) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, markdown);
  }

  const manifest = {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    name: PLUGIN_NAME,
    version: packageJson.version,
    description: '用于开发、缺陷修复和代码审查的工程规范。',
  };
  await writeFile(join(pluginDirectory, 'plugin.json'), JSON.stringify(manifest, null, 2) + '\n');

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
  const marketplaceMetadata = join(marketplaceDirectory, '.agents', 'plugins');
  await mkdir(marketplaceMetadata, { recursive: true });
  await writeFile(
    join(marketplaceMetadata, 'marketplace.json'),
    JSON.stringify(marketplace, null, 2) + '\n',
  );
  return packageJson.version;
}

function validatePluginReferences(documents: ReadonlyMap<string, string>): void {
  const outputFiles = new Set(Array.from(documents.keys(), (path) => resolve(path)));
  for (const [path, markdown] of documents) {
    const document = pathToFileURL(path);
    for (const [, bracketed, unbracketed] of markdown.matchAll(/\]\(\s*(?:<([^>]+)>|([^\s)]+))/g)) {
      const link = bracketed ?? unbracketed;
      if (/^(?:https?:|mailto:|#)/i.test(link)) {
        continue;
      }
      if (
        !link.startsWith('/') &&
        !/[:\\]/.test(link) &&
        outputFiles.has(fileURLToPath(new URL(link, document)))
      ) {
        continue;
      }
      throw Object.assign(new Error(`Invalid plugin reference in ${path}: ${link}`), {
        code: 'INVALID_PLUGIN_REFERENCE',
      });
    }
  }
}
