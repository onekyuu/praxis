import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { marketplaceName as MARKETPLACE } from '../distribution.js';
import type { HostAction } from '../contracts.js';

const PLUGIN = `praxis@${MARKETPLACE}`;
const execFileAsync = promisify(execFile);
type RunClaudeCode = (args: readonly string[]) => Promise<string>;
type ClaudeCodeAction = HostAction | 'enable-plugin' | 'list-sources' | 'list-plugins';
type ClaudeCodeErrorCode =
  | 'SOURCE_CONFLICT'
  | 'INVALID_HOST_RESPONSE'
  | 'CLAUDE_CODE_UNAVAILABLE'
  | 'CLAUDE_CODE_CAPABILITY_UNAVAILABLE'
  | 'POLICY_DENIED'
  | 'CLAUDE_CODE_COMMAND_FAILED';

export class ClaudeCodeHostError extends Error {
  constructor(
    readonly code: ClaudeCodeErrorCode,
    readonly action: ClaudeCodeAction,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ClaudeCodeHostError';
  }
}

async function runClaudeCode(args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync('claude', [...args], { timeout: 30_000 });
  return stdout;
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(action: ClaudeCodeAction, message: string): never {
  throw new ClaudeCodeHostError('INVALID_HOST_RESPONSE', action, message);
}

function parse(output: string, action: ClaudeCodeAction): unknown {
  try {
    return JSON.parse(output);
  } catch (cause) {
    throw new ClaudeCodeHostError(
      'INVALID_HOST_RESPONSE',
      action,
      'Claude Code returned invalid JSON.',
      { cause },
    );
  }
}

function lastLine(output: string): string {
  return output.trim().split(/\r?\n/).at(-1) ?? '';
}

function failure(action: ClaudeCodeAction, message: string, cause?: unknown): ClaudeCodeHostError {
  return new ClaudeCodeHostError(
    /(?:blocked|denied|disabled|disallowed|prohibited) by (?:[^\r\n]* )?policy\b|\bpolicy[_ -]denied\b/i.test(
      message,
    )
      ? 'POLICY_DENIED'
      : 'CLAUDE_CODE_COMMAND_FAILED',
    action,
    message,
    { cause },
  );
}

async function runHostCommand(
  run: RunClaudeCode,
  action: ClaudeCodeAction,
  args: readonly string[],
): Promise<string> {
  try {
    return await run(args);
  } catch (cause) {
    if (cause instanceof Error && 'code' in cause && cause.code === 'ENOENT') {
      throw new ClaudeCodeHostError(
        'CLAUDE_CODE_UNAVAILABLE',
        action,
        'Claude Code CLI was not found on PATH.',
        { cause },
      );
    }
    let message = cause instanceof Error ? cause.message : 'Claude Code command failed.';
    if (
      cause instanceof Error &&
      'stderr' in cause &&
      typeof cause.stderr === 'string' &&
      cause.stderr.trim()
    ) {
      message = cause.stderr.trim();
    }
    if (cause instanceof Error && 'stdout' in cause && typeof cause.stdout === 'string') {
      try {
        const result: unknown = JSON.parse(lastLine(cause.stdout));
        if (object(result) && typeof result.message === 'string') message = result.message;
      } catch {
        /* A usage error may have no JSON result; retain stderr and exit failure. */
      }
    }
    throw failure(action, message, cause);
  }
}

async function canonical(path: string): Promise<string> {
  const absolute = resolve(path);
  return realpath(absolute).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return absolute;
    throw error;
  });
}

async function list(
  run: RunClaudeCode,
  action: 'list-sources' | 'list-plugins',
): Promise<Record<string, unknown>[]> {
  const args =
    action === 'list-sources'
      ? ['plugin', 'marketplace', 'list', '--json']
      : ['plugin', 'list', '--json'];
  const value = parse(await runHostCommand(run, action, args), action);
  if (!Array.isArray(value) || !value.every(object))
    invalid(action, 'Claude Code did not return a valid list.');
  const key = action === 'list-sources' ? 'name' : 'id';
  if (!value.every((entry) => typeof entry[key] === 'string' && entry[key].length > 0))
    invalid(action, 'Claude Code list contains an invalid identifier.');
  return value;
}

export async function isClaudeCodeMarketplaceRegistered(
  root: string,
  run: RunClaudeCode = runClaudeCode,
): Promise<boolean> {
  const entries = (await list(run, 'list-sources')).filter((entry) => entry.name === MARKETPLACE);
  if (entries.length === 0) return false;
  const entry = entries[0];
  if (
    entries.length !== 1 ||
    entry.source !== 'directory' ||
    typeof entry.path !== 'string' ||
    !isAbsolute(entry.path) ||
    (await canonical(entry.path)) !== (await canonical(root))
  ) {
    throw new ClaudeCodeHostError(
      'SOURCE_CONFLICT',
      'list-sources',
      'The requested Claude Code marketplace has another or unverified source.',
    );
  }
  return true;
}

export async function getClaudeCodeInstalledPlugin(
  root: string,
  run: RunClaudeCode = runClaudeCode,
): Promise<{ readonly version: string; readonly enabled: boolean } | null> {
  const entries = (await list(run, 'list-plugins')).filter((entry) => entry.id === PLUGIN);
  if (entries.some((entry) => typeof entry.scope !== 'string'))
    invalid('list-plugins', 'Claude Code did not report the plugin scope.');
  const userEntries = entries.filter((entry) => entry.scope === 'user');
  if (userEntries.length === 0) return null;
  const entry = userEntries[0];
  // For enabled in-place plugins, version is the cached install version, not the loaded folder.
  const version =
    entry.enabled === true ? entry.folderVersion : (entry.folderVersion ?? entry.version);
  if (
    userEntries.length !== 1 ||
    typeof version !== 'string' ||
    !version ||
    version === 'unknown' ||
    typeof entry.enabled !== 'boolean' ||
    typeof entry.readFromFolder !== 'string' ||
    !isAbsolute(entry.readFromFolder) ||
    (await canonical(entry.readFromFolder)) !== (await canonical(join(root, 'plugins/praxis')))
  ) {
    invalid(
      'list-plugins',
      'Claude Code did not report a unique user plugin from the expected local folder with a known version and enabled state.',
    );
  }
  return { version, enabled: entry.enabled };
}

async function writeCommand(
  run: RunClaudeCode,
  action: ClaudeCodeAction,
  command: string,
  target: string,
): Promise<void> {
  const marketplace = command.startsWith('marketplace-');
  const args = marketplace
    ? ['plugin', 'marketplace', command.slice('marketplace-'.length)]
    : ['plugin', command];
  const value = parse(
    lastLine(
      await runHostCommand(run, action, [
        ...args,
        target,
        '--scope',
        'user',
        '--json',
        ...(command === 'uninstall' ? ['--keep-data'] : []),
      ]),
    ),
    action,
  );
  if (
    !object(value) ||
    value.command !== command ||
    typeof value.message !== 'string' ||
    (value.outcome !== 'ok' && value.outcome !== 'failed')
  )
    invalid(action, 'Claude Code did not return the expected command result.');
  if (value.outcome === 'failed') throw failure(action, value.message);
  if (
    (value.scope !== undefined && value.scope !== 'user') ||
    (value.pluginId !== undefined && value.pluginId !== PLUGIN) ||
    (value.marketplace !== undefined && value.marketplace !== MARKETPLACE)
  )
    invalid(action, 'Claude Code reported a different plugin, source, or scope.');
}

export async function applyClaudeCodeHostActions(
  root: string,
  actions: readonly HostAction[],
  run: RunClaudeCode = runClaudeCode,
  beforeAction?: (action: HostAction) => Promise<void>,
): Promise<void> {
  if (!actions.length) return;
  root = await canonical(root);
  let registered = await isClaudeCodeMarketplaceRegistered(root, run);
  const checkBeforeWrite = async (action: HostAction) => {
    await beforeAction?.(action);
    if ((await isClaudeCodeMarketplaceRegistered(root, run)) !== (action !== 'add-source')) {
      throw new ClaudeCodeHostError(
        'SOURCE_CONFLICT',
        action,
        'The Claude marketplace registration changed after confirmation.',
      );
    }
  };
  for (const action of actions) {
    if (action === 'add-source') {
      if (!registered) {
        await checkBeforeWrite(action);
        await writeCommand(run, action, 'marketplace-add', root);
        registered = await isClaudeCodeMarketplaceRegistered(root, run);
        if (!registered) invalid(action, 'Claude Code did not register the local marketplace.');
      }
    } else if (action === 'uninstall-plugin') {
      const plugin = await getClaudeCodeInstalledPlugin(root, run);
      if (plugin) {
        await checkBeforeWrite(action);
        await writeCommand(run, action, 'uninstall', PLUGIN);
        if (await getClaudeCodeInstalledPlugin(root, run))
          invalid(action, 'Claude Code still reports the user plugin after uninstall.');
      }
    } else if (action === 'remove-source') {
      if (registered) {
        // The caller proves local manifest ownership; the host list guards additional consumers.
        await checkBeforeWrite(action);
        const remaining = await list(run, 'list-plugins');
        if (
          remaining.some(
            (entry) => typeof entry.id === 'string' && entry.id.endsWith(`@${MARKETPLACE}`),
          )
        ) {
          throw new ClaudeCodeHostError(
            'SOURCE_CONFLICT',
            action,
            'The Claude Code marketplace still has installed consumers; retain its local files.',
          );
        }
        await writeCommand(run, action, 'marketplace-remove', MARKETPLACE);
        registered = await isClaudeCodeMarketplaceRegistered(root, run);
        if (registered) invalid(action, 'Claude Code still reports the marketplace after removal.');
      }
    } else if (action === 'install-plugin' || action === 'refresh-plugin') {
      if (!registered)
        throw new ClaudeCodeHostError(
          'SOURCE_CONFLICT',
          action,
          'Register the local Claude Code marketplace before installing Praxis.',
        );
      let plugin = await getClaudeCodeInstalledPlugin(root, run);
      if (!plugin || action === 'refresh-plugin') {
        await checkBeforeWrite(action);
        await writeCommand(run, action, plugin ? 'update' : 'install', PLUGIN);
        plugin = await getClaudeCodeInstalledPlugin(root, run);
        if (!plugin) invalid(action, 'Claude Code did not install the user plugin.');
      }
      if (!plugin.enabled) {
        await checkBeforeWrite(action);
        await writeCommand(run, 'enable-plugin', 'enable', PLUGIN);
        plugin = await getClaudeCodeInstalledPlugin(root, run);
        if (!plugin?.enabled)
          invalid('enable-plugin', 'Claude Code did not enable the user plugin.');
      }
    }
  }
}

export async function isClaudeCodePluginAttached(
  root: string,
  version: string,
  run: RunClaudeCode = runClaudeCode,
): Promise<boolean> {
  const plugin = await getClaudeCodeInstalledPlugin(root, run);
  return plugin !== null && plugin.enabled && plugin.version === version;
}

export async function inspectClaudeCodeSourceUsage(
  root: string,
  run: RunClaudeCode = runClaudeCode,
): Promise<'exclusive' | 'shared' | 'plugin-in-use'> {
  await isClaudeCodeMarketplaceRegistered(root, run);
  const entries = (await list(run, 'list-plugins')).filter(
    (entry) => typeof entry.id === 'string' && entry.id.endsWith(`@${MARKETPLACE}`),
  );
  if (entries.some((entry) => typeof entry.scope !== 'string'))
    invalid('list-plugins', 'Claude Code did not report a source consumer scope.');
  if (
    entries.some(
      (entry) => entry.id === PLUGIN && (entry.scope !== 'user' || entry.projectEnabled === true),
    )
  )
    return 'plugin-in-use';
  return entries.some((entry) => entry.id !== PLUGIN) ? 'shared' : 'exclusive';
}

export async function checkClaudeCodeInstallCommands(
  actions: readonly HostAction[],
  run: RunClaudeCode = runClaudeCode,
): Promise<void> {
  const checked = new Set<string>();
  for (const action of actions) {
    const commands =
      action === 'add-source'
        ? ['marketplace-add']
        : action === 'remove-source'
          ? ['marketplace-remove']
          : action === 'uninstall-plugin'
            ? ['uninstall']
            : action === 'refresh-plugin'
              ? ['update', 'install', 'enable']
              : ['install', 'enable'];
    for (const command of commands) {
      if (checked.has(command)) continue;
      checked.add(command);
      const args = command.startsWith('marketplace-')
        ? ['plugin', 'marketplace', command.slice('marketplace-'.length)]
        : ['plugin', command];
      const dependency = `claude ${args.join(' ')} --scope user --json`;
      let help: string;
      try {
        help = await runHostCommand(run, action, [...args, '--help']);
      } catch (cause) {
        if (cause instanceof ClaudeCodeHostError && cause.code === 'CLAUDE_CODE_COMMAND_FAILED') {
          throw new ClaudeCodeHostError('CLAUDE_CODE_CAPABILITY_UNAVAILABLE', action, dependency, {
            cause,
          });
        }
        throw cause;
      }
      const usage = help.split('\n').find((line) => line.startsWith('Usage: '));
      const prefix = `Usage: claude ${args.join(' ')}`;
      if (
        !(usage?.startsWith(prefix + ' ') || usage?.startsWith(prefix + '|')) ||
        !/^[ \t]+--json(?:[ \t]|$)/m.test(help) ||
        !/^[ \t]+(?:-s, )?--scope[ \t]/m.test(help) ||
        (command === 'uninstall' && !/^[ \t]+--keep-data(?:[ \t]|$)/m.test(help))
      ) {
        throw new ClaudeCodeHostError('CLAUDE_CODE_CAPABILITY_UNAVAILABLE', action, dependency);
      }
    }
  }
}
