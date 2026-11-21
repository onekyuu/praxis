import { homedir } from 'node:os';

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

export function readUpgradePlugin(packageDirectory: string): Promise<InstallStatus> {
  return getInstallStatus({ packageDirectory, homeDirectory: homedir() });
}

export async function planUpgradePlugin(
  packageDirectory: string,
  targetVersion: string,
  projected: boolean,
): Promise<UpgradePluginPlan> {
  const status = await readUpgradePlugin(packageDirectory);
  if (status.conflict) throw new UpgradePluginError(status.conflict);
  const { host, targetDirectory, version, publication } = status;
  const hostVersion = 'version' in host ? host.version : null;
  const downgrade = [version, hostVersion].some(
    (installed) => isStableVersion(installed) && compareVersions(installed, targetVersion) > 0,
  );
  let preview: InstallPreview | undefined;
  if (version === null) {
    if (
      status.resources !== 'absent' ||
      (host.state !== 'unregistered' &&
        !(host.state === 'unconfirmed' && host.code === 'CODEX_UNAVAILABLE'))
    ) {
      throw new UpgradePluginError('SOURCE_CONFLICT');
    }
  } else if (!downgrade) {
    if (!isStableVersion(version) || (hostVersion !== null && !isStableVersion(hostVersion))) {
      throw new UpgradePluginError('INVALID_PACKAGE_VERSION');
    }
    const result = await previewLocalInstall(
      { client: 'codex' },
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
      targetVersion,
      targetDirectory,
      version,
      publication,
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
): Promise<InstallStatus> {
  if (plan.confirmation !== approved || plan.downgrade) {
    throw new UpgradePluginError('INSTALL_PREVIEW_CHANGED');
  }
  if (!plan.preview) return plan.status;
  if (plan.preview.maintenance !== 'unchanged') {
    await applyInstall(plan.preview, {
      packageDirectory,
      homeDirectory: homedir(),
      verifyAttachment: true,
    });
  }
  const status = await readUpgradePlugin(packageDirectory);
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
  return status;
}
