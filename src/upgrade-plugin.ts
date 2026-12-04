import { homedir } from 'node:os';

import type { ClientId } from './contracts.js';
import {
  applyInstall,
  getInstallStatus,
  type InstallPreview,
  type InstallStatus,
  previewLocalInstall,
} from './installation.js';
import { compareVersions, isStableVersion } from './npm-upgrade.js';

export class UpgradePluginError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export interface UpgradePluginPlan {
  readonly status: InstallStatus;
  readonly preview?: InstallPreview;
  readonly downgrade: boolean;
  readonly confirmation: string;
}

export function readUpgradePlugin(
  packageDirectory: string,
  client: ClientId,
): Promise<InstallStatus> {
  return getInstallStatus({ packageDirectory, homeDirectory: homedir(), client });
}

export async function planUpgradePlugin(
  packageDirectory: string,
  targetVersion: string,
  projected: boolean,
  client: ClientId,
): Promise<UpgradePluginPlan> {
  const status = await readUpgradePlugin(packageDirectory, client);
  if (status.conflict) throw new UpgradePluginError(status.conflict);
  const { host, targetDirectory, version, publication } = status;
  const retainedForOtherScope =
    publication === 'retained' && (host.state === 'registered' || host.state === 'unregistered');
  if (publication === 'retained' && host.state === 'unconfirmed') {
    throw new UpgradePluginError(host.code);
  }
  const hostVersion = 'version' in host ? host.version : null;
  const downgrade =
    !retainedForOtherScope &&
    [version, hostVersion].some(
      (installed) => isStableVersion(installed) && compareVersions(installed, targetVersion) > 0,
    );
  let preview: InstallPreview | undefined;
  if (version === null) {
    if (
      status.resources !== 'absent' ||
      (host.state !== 'unregistered' &&
        !(host.state === 'registered' && status.sharedMarketplace === true) &&
        !(
          host.state === 'unconfirmed' &&
          host.code ===
            {
              codex: 'CODEX_UNAVAILABLE',
              'claude-code': 'CLAUDE_CODE_UNAVAILABLE',
              pi: 'PI_UNAVAILABLE',
            }[client]
        ))
    ) {
      throw new UpgradePluginError('SOURCE_CONFLICT');
    }
  } else if (!downgrade && !retainedForOtherScope) {
    if (!isStableVersion(version) || (hostVersion !== null && !isStableVersion(hostVersion))) {
      throw new UpgradePluginError('INVALID_PACKAGE_VERSION');
    }
    const result = await previewLocalInstall(
      { client },
      { packageDirectory, homeDirectory: homedir() },
      projected ? targetVersion : undefined,
    );
    if (!result.ok) throw new UpgradePluginError(result.error.code);
    preview = result.value;
    const issue = preview.conflicts[0] ?? preview.limitations[0];
    if (issue) throw new UpgradePluginError(issue);
    if (
      preview.installedVersion !== version ||
      preview.candidateVersion !== targetVersion ||
      preview.targetDirectory !== targetDirectory ||
      preview.deployment === 'create'
    ) {
      throw new UpgradePluginError('INSTALL_PREVIEW_CHANGED');
    }
  }
  return {
    status,
    preview,
    downgrade,
    confirmation: JSON.stringify({
      client,
      targetVersion,
      targetDirectory,
      version,
      publication,
      sharedMarketplace: status.sharedMarketplace,
      host,
      targetIdentity: preview?.targetIdentity,
      deployment: preview?.deployment,
      actions: preview?.hostActions,
    }),
  };
}

export async function applyUpgradePlugin(
  plan: UpgradePluginPlan,
  approved: string,
  packageDirectory: string,
  targetVersion: string,
): Promise<InstallStatus & { readonly hookDefinitionsChanged?: boolean }> {
  if (plan.confirmation !== approved || plan.downgrade) {
    throw new UpgradePluginError('INSTALL_PREVIEW_CHANGED');
  }
  if (!plan.preview) return plan.status;
  let hookDefinitionsChanged = false;
  if (plan.preview.maintenance !== 'unchanged') {
    ({ hookDefinitionsChanged } = await applyInstall(plan.preview, {
      packageDirectory,
      homeDirectory: homedir(),
      verifyAttachment: true,
    }));
  }
  const status = await readUpgradePlugin(packageDirectory, plan.status.client);
  if (
    status.conflict ||
    status.resources !== 'complete' ||
    status.publication !== 'attached' ||
    status.version !== targetVersion ||
    status.host.state !== 'enabled' ||
    status.host.version !== targetVersion
  ) {
    throw new UpgradePluginError(status.conflict ?? 'INSTALL_PREVIEW_CHANGED');
  }
  return { ...status, hookDefinitionsChanged };
}
