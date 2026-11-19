import { selectResources } from '../catalog.js';
import type { ClientId } from '../contracts.js';
import {
  CodexHostError,
  getCodexInstalledPlugin,
  isCodexMarketplaceRegistered,
} from '../hosts/codex.js';
import { InstallApplyError } from './errors.js';
import {
  checkLocalMarketplace,
  checkNewMarketplace,
  findOwnedInstall,
  hasCompletePlugin,
  resolveInstallPaths,
  type StatusOptions,
} from './local-state.js';

type InstallHostStatus =
  | { readonly state: 'not-checked' | 'source-conflict' | 'unregistered' | 'registered' }
  | {
      readonly state: 'unconfirmed';
      readonly marketplace: 'unconfirmed' | 'registered';
      readonly action: CodexHostError['action'];
      readonly code: CodexHostError['code'];
    }
  | { readonly state: 'enabled' | 'disabled'; readonly version: string };

export interface InstallStatus {
  readonly client: ClientId;
  readonly targetDirectory: string;
  readonly version: string | null;
  readonly resources: 'absent' | 'incomplete' | 'complete' | 'unverified';
  readonly publication: 'absent' | 'pending' | 'attached' | 'unverified';
  readonly conflict?: 'TARGET_UNOWNED' | 'INVALID_TARGET' | 'SOURCE_CONFLICT';
  readonly host: InstallHostStatus;
  readonly nextAction:
    | 'install'
    | 'reapply'
    | 'check-host'
    | 'resolve-conflict'
    | 'enable-plugin'
    | 'reload-or-start-new-session';
  readonly taskVerification: 'unverified';
}

export async function getInstallStatus(options: StatusOptions): Promise<InstallStatus> {
  const { home, root, targetDirectory } = await resolveInstallPaths(options.homeDirectory);
  const base = { client: 'codex', targetDirectory, taskVerification: 'unverified' } satisfies Pick<
    InstallStatus,
    'client' | 'targetDirectory' | 'taskVerification'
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
    return { ...base, ...local, host, nextAction: getStatusNextAction(local, host) };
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
): InstallStatus['nextAction'] {
  if (host.state === 'unconfirmed') {
    return 'check-host';
  }
  if (local.resources === 'absent' && host.state === 'unregistered') {
    return 'install';
  }
  if (
    local.resources !== 'complete' ||
    local.publication !== 'attached' ||
    (host.state !== 'enabled' && host.state !== 'disabled') ||
    host.version !== local.version
  ) {
    return 'reapply';
  }
  return host.state === 'disabled' ? 'enable-plugin' : 'reload-or-start-new-session';
}

async function getInstallHostStatus(
  root: string,
  runCodex: StatusOptions['runCodex'],
): Promise<InstallHostStatus> {
  let marketplace: 'unconfirmed' | 'registered' = 'unconfirmed';
  try {
    if (!(await isCodexMarketplaceRegistered(root, runCodex))) {
      return { state: 'unregistered' };
    }
    marketplace = 'registered';
    const plugin = await getCodexInstalledPlugin(root, runCodex);
    if (!plugin) {
      return { state: 'registered' };
    }
    return { state: plugin.enabled ? 'enabled' : 'disabled', version: plugin.version };
  } catch (error) {
    if (!(error instanceof CodexHostError) || error.code === 'SOURCE_CONFLICT') {
      throw error;
    }
    return { state: 'unconfirmed', marketplace, action: error.action, code: error.code };
  }
}
