import { findPackageJSON } from 'node:module';
import { dirname } from 'node:path';

import { selectResources } from '../catalog.js';
import type { ClientId } from '../contracts.js';
import { CodexHostError, readCodexPackageVersion } from '../hosts/codex.js';
import { InstallApplyError } from './errors.js';
import { getInstallHostStatus, type InstallHostStatus } from './host-status.js';
import {
  checkLocalMarketplace,
  checkNewMarketplace,
  findOwnedInstall,
  hasCompletePlugin,
  resolveInstallPaths,
  type StatusOptions,
} from './local-state.js';

export interface InstallStatus {
  readonly client: ClientId;
  readonly targetDirectory: string;
  readonly candidateVersion: string | null;
  readonly version: string | null;
  readonly resources: 'absent' | 'incomplete' | 'complete' | 'unverified';
  readonly publication: 'absent' | 'pending' | 'attached' | 'unverified';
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
  const { home, root, targetDirectory } = await resolveInstallPaths(options.homeDirectory);
  const manifest = options.packageDirectory ? undefined : findPackageJSON(import.meta.url);
  const packageDirectory = options.packageDirectory ?? (manifest ? dirname(manifest) : undefined);
  const candidateVersion = packageDirectory
    ? await readCodexPackageVersion(packageDirectory)
    : null;
  const base = {
    client: 'codex',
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
    const existing = await findOwnedInstall(home, targetDirectory);
    if (existing) {
      const selected = selectResources({ client: 'codex' });
      if (!selected.ok) {
        throw new InstallApplyError(selected.error.code, selected.error.message);
      }
      const resources = (await hasCompletePlugin(targetDirectory, selected.value.resources))
        ? 'complete'
        : 'incomplete';
      local = { resources, version: existing.record.version, publication: existing.record.status };
      await checkLocalMarketplace(root, true);
    } else {
      local = { resources: 'absent', version: null, publication: 'absent' };
      await checkNewMarketplace(home, root);
    }
    const host = await getInstallHostStatus(root, options.runCodex);
    return {
      ...base,
      ...local,
      host,
      nextAction: getStatusNextAction(local, host, candidateVersion),
    };
  } catch (error) {
    if (
      (error instanceof InstallApplyError &&
        (error.code === 'INVALID_TARGET' ||
          error.code === 'TARGET_UNOWNED' ||
          error.code === 'SOURCE_CONFLICT')) ||
      (error instanceof CodexHostError && error.code === 'SOURCE_CONFLICT')
    ) {
      return {
        ...base,
        ...local,
        conflict: error.code,
        host: { state: error instanceof CodexHostError ? 'source-conflict' : 'not-checked' },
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
