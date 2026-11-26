import { findPackageJSON } from 'node:module';
import { dirname } from 'node:path';

import { selectResources } from '../catalog.js';
import type { ClientId } from '../contracts.js';
import { readPackageVersion } from '../hosts/plugin-content.js';
import { hostRunner, isHostError } from './adapter.js';
import { InstallApplyError } from './errors.js';
import { getInstallHostStatus, type InstallHostStatus } from './host-status.js';
import {
  checkLocalMarketplace,
  checkNewMarketplace,
  findOwnedInstall,
  hasCompletePlugin,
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
      const resources = (await hasCompletePlugin(targetDirectory, selected.value.resources, client))
        ? 'complete'
        : 'incomplete';
      local = { resources, version: existing.record.version, publication: existing.record.status };
      await checkLocalMarketplace(root, client, client === 'codex');
    } else {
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
    return {
      ...base,
      ...local,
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
