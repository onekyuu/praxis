import { readFile } from 'node:fs/promises';
import { findPackageJSON } from 'node:module';
import { dirname, join } from 'node:path';

import { selectResources } from '../catalog.js';
import type { ClientId } from '../contracts.js';
import { readPackageVersion } from '../hosts/plugin-content.js';
import { installAdapter, hostRunner, isHostError } from './adapter.js';
import { InstallApplyError } from './errors.js';
import { getInstallHostStatus, type InstallHostStatus } from './host-status.js';
import {
  checkLocalMarketplace,
  checkNewMarketplace,
  findOwnedInstall,
  hasCompletePlugin,
  hasPluginFiles,
  resolveInstallPaths,
  statIfPresent,
  type StatusOptions,
} from './local-state.js';

export interface InstallStatus {
  readonly client: ClientId;
  readonly targetDirectory: string;
  readonly sharedMarketplace?: boolean;
  readonly candidateVersion: string | null;
  readonly version: string | null;
  readonly resources: 'absent' | 'incomplete' | 'complete' | 'unverified';
  readonly skills: InstallStatus['resources'];
  readonly hooks: {
    readonly deployment: InstallStatus['resources'];
    readonly state: 'available' | 'pending-trust' | 'disabled' | 'unknown';
  };
  readonly publication: 'absent' | 'pending' | 'attached' | 'retained' | 'unverified';
  readonly conflict?: 'TARGET_UNOWNED' | 'INVALID_TARGET' | 'SOURCE_CONFLICT';
  readonly host: InstallHostStatus;
  readonly nextAction:
    | 'install'
    | 'upgrade'
    | 'repair-files'
    | 'retry-attachment'
    | 'reapply'
    | 'check-host'
    | 'resolve-conflict'
    | 'enable-plugin'
    | 'reload-or-start-new-session';
  readonly taskVerification: 'unverified';
}

export async function getInstallStatus(
  options: StatusOptions & { readonly packageDirectory?: string },
): Promise<InstallStatus> {
  const client = options.client ?? 'codex';
  const { home, root, targetDirectory } = await resolveInstallPaths(options.homeDirectory, client);
  const manifest = options.packageDirectory ? undefined : findPackageJSON(import.meta.url);
  const packageDirectory = options.packageDirectory ?? (manifest ? dirname(manifest) : undefined);
  const candidateVersion = packageDirectory ? await readPackageVersion(packageDirectory) : null;
  const base = {
    client,
    targetDirectory,
    candidateVersion,
    taskVerification: 'unverified',
  } satisfies Pick<
    InstallStatus,
    'client' | 'targetDirectory' | 'candidateVersion' | 'taskVerification'
  >;
  let components: Pick<InstallStatus, 'skills' | 'hooks'> = {
    skills: 'unverified',
    hooks: { deployment: 'unverified', state: 'unknown' },
  };
  let local: Pick<InstallStatus, 'resources' | 'publication' | 'version'> = {
    version: null,
    resources: 'unverified',
    publication: 'unverified',
  };
  try {
    let sharedMarketplace = false;
    const existing = await findOwnedInstall(home, targetDirectory, client);
    if (existing) {
      const selected = selectResources({ client });
      if (!selected.ok) {
        throw new InstallApplyError(selected.error.code, selected.error.message);
      }
      const files = installAdapter(client).files(selected.value.resources);
      components = {
        skills: (await hasPluginFiles(
          targetDirectory,
          files.filter((path) => path.startsWith('skills/') || path.startsWith('references/')),
        ))
          ? 'complete'
          : 'incomplete',
        hooks: {
          deployment: (await hasPluginFiles(
            targetDirectory,
            files.filter(
              (path) => path.startsWith('hooks/') || (client === 'pi' && path === 'package.json'),
            ),
          ))
            ? 'complete'
            : 'incomplete',
          state: 'unknown',
        },
      };
      const resources = (await hasCompletePlugin(targetDirectory, selected.value.resources, client))
        ? 'complete'
        : 'incomplete';
      local = { resources, version: existing.record.version, publication: existing.record.status };
      await checkLocalMarketplace(root, client, client === 'codex');
    } else {
      components = { skills: 'absent', hooks: { deployment: 'absent', state: 'unknown' } };
      local = { resources: 'absent', version: null, publication: 'absent' };
      if (client === 'claude-code' && (await statIfPresent(root))?.isDirectory()) {
        if ((await checkLocalMarketplace(root, client)) !== 'shared') {
          throw new InstallApplyError(
            'SOURCE_CONFLICT',
            'The dedicated marketplace has no owned plugin.',
          );
        }
        sharedMarketplace = true;
      } else {
        await checkNewMarketplace(home, root);
      }
    }
    const host = await getInstallHostStatus(client, root, hostRunner(client, options));
    components = {
      ...components,
      hooks: {
        ...components.hooks,
        state:
          host.state === 'disabled'
            ? 'disabled'
            : components.hooks.deployment === 'complete' &&
                host.state === 'enabled' &&
                host.version === local.version
              ? await getHookState(client, targetDirectory, options)
              : 'unknown',
      },
    };
    return {
      ...base,
      ...local,
      ...components,
      ...(sharedMarketplace && { sharedMarketplace }),
      host,
      nextAction: getStatusNextAction(local, host, candidateVersion),
    };
  } catch (error) {
    if (
      (error instanceof InstallApplyError &&
        (error.code === 'INVALID_TARGET' ||
          error.code === 'TARGET_UNOWNED' ||
          error.code === 'SOURCE_CONFLICT')) ||
      (isHostError(error) && error.code === 'SOURCE_CONFLICT')
    ) {
      return {
        ...base,
        ...local,
        ...components,
        conflict: error.code,
        host: { state: isHostError(error) ? 'source-conflict' : 'not-checked' },
        nextAction: 'resolve-conflict',
      };
    }
    throw error;
  }
}

function getStatusNextAction(
  local: Pick<InstallStatus, 'resources' | 'publication' | 'version'>,
  host: InstallHostStatus,
  candidateVersion: string | null,
): InstallStatus['nextAction'] {
  if (host.state === 'unconfirmed') {
    return 'check-host';
  }
  if (
    local.publication === 'retained' &&
    (host.state === 'unregistered' || host.state === 'registered')
  )
    return 'install';
  if (local.resources === 'absent' && host.state === 'unregistered') {
    return 'install';
  }
  if (candidateVersion !== null && local.version !== null && local.version !== candidateVersion) {
    return 'upgrade';
  }
  if (local.resources === 'incomplete') {
    return 'repair-files';
  }
  if (local.resources !== 'complete') {
    return 'reapply';
  }
  if (
    local.publication !== 'attached' ||
    (host.state !== 'enabled' && host.state !== 'disabled') ||
    host.version !== local.version
  ) {
    return 'retry-attachment';
  }
  return host.state === 'disabled' ? 'enable-plugin' : 'reload-or-start-new-session';
}

async function getHookState(
  client: ClientId,
  targetDirectory: string,
  options: StatusOptions,
): Promise<InstallStatus['hooks']['state']> {
  try {
    if (options.readHookState) return await options.readHookState();
    if (client === 'codex') {
      if (options.runCodex) return 'unknown';
      const { readCodexHookState } = await import('../hosts/codex-hook-status.js');
      return await readCodexHookState(targetDirectory, options.cwd);
    }
    if (client === 'pi') {
      const { piHookPolicy } = await import('../hosts/pi.js');
      return await piHookPolicy(targetDirectory, options.homeDirectory);
    }
    return await readClaudeHookPolicy(options);
  } catch {
    return 'unknown';
  }
}

async function readClaudeHookPolicy(options: StatusOptions): Promise<'disabled' | 'unknown'> {
  const cwd = options.cwd ?? process.cwd();
  let disabled: boolean | undefined;
  for (const path of [
    join(process.env.CLAUDE_CONFIG_DIR || join(options.homeDirectory, '.claude'), 'settings.json'),
    join(cwd, '.claude', 'settings.json'),
    join(cwd, '.claude', 'settings.local.json'),
  ]) {
    const settings = await readSettings(path);
    if ('disableAllHooks' in settings) {
      if (typeof settings.disableAllHooks !== 'boolean') return 'unknown';
      disabled = settings.disableAllHooks;
    }
  }
  // No positive availability claim: managed policy and session overrides may be invisible.
  return disabled === true ? 'disabled' : 'unknown';
}

async function readSettings(path: string): Promise<Record<string, unknown>> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return {};
    throw error;
  }
  const settings: unknown = JSON.parse(raw);
  if (!settings || typeof settings !== 'object' || Array.isArray(settings))
    throw new Error('Invalid hook settings');
  return settings as Record<string, unknown>;
}
