import { rm, rmdir } from 'node:fs/promises';
import { dirname } from 'node:path';

import { selectResources } from '../catalog.js';
import type { HostAction, Result } from '../contracts.js';
import {
  applyCodexHostActions,
  getCodexInstalledPlugin,
  isCodexMarketplaceRegistered,
  resolveCodexMarketplaceManifest,
  resolveCodexPluginDirectory,
} from '../hosts/codex.js';
import { InstallApplyError, type InstallStep } from './errors.js';
import {
  checkDirectoryPath,
  checkLocalMarketplace,
  checkSameInstall,
  describeInstallFailure,
  findOwnedInstall,
  resolveApplyPaths,
  resolveInstallPaths,
  type OwnedInstall,
  type StatusOptions,
} from './local-state.js';
import { blockedPreview, buildInstallPreview, type InstallPreview } from './plan.js';

export async function previewUninstall(options: StatusOptions): Promise<Result<InstallPreview>> {
  const resolved = selectResources({ client: 'codex' });
  if (!resolved.ok) {
    return resolved;
  }
  const { home, root, targetDirectory } = await resolveInstallPaths(options.homeDirectory);
  try {
    const { install, registered, ownership } = await inspectUninstall(home, root, options.runCodex);
    const preview = buildInstallPreview(
      resolved.value,
      targetDirectory,
      install !== undefined,
      install && registered ? ownership : 'absent',
      [],
      [],
      'remove',
    );
    return {
      ok: true,
      value: { ...preview, removesMarketplace: install !== undefined && ownership === 'owned' },
    };
  } catch (error) {
    return blockedPreview(resolved.value, targetDirectory, 'remove', error);
  }
}

interface UninstallState {
  readonly install: OwnedInstall | undefined;
  readonly ownership: 'owned' | 'shared';
  readonly registered: boolean;
}

async function inspectUninstall(
  home: string,
  root: string,
  runCodex: StatusOptions['runCodex'],
): Promise<UninstallState> {
  const targetDirectory = resolveCodexPluginDirectory(root);
  const install = await findOwnedInstall(home, targetDirectory);
  const ownership = install ? await checkLocalMarketplace(root) : undefined;
  const registered = await isCodexMarketplaceRegistered(root, runCodex);
  if (install && ownership) {
    await checkSameInstall(home, targetDirectory, install);
    if (ownership !== (await checkLocalMarketplace(root))) {
      throw new InstallApplyError('SOURCE_CONFLICT', 'The marketplace changed during inspection.');
    }
    return { install, ownership: ownership === 'exclusive' ? 'owned' : 'shared', registered };
  }
  if (registered) {
    if (
      (await checkLocalMarketplace(root)) !== 'shared' ||
      (await getCodexInstalledPlugin(root, runCodex)) !== null
    ) {
      throw new InstallApplyError(
        'SOURCE_CONFLICT',
        'The registered plugin ownership is unverified.',
      );
    }
  }
  return { install: undefined, ownership: 'shared', registered };
}

export async function applyUninstall(
  preview: InstallPreview,
  options: StatusOptions,
): Promise<void> {
  if (
    (preview.deployment !== 'remove' && preview.deployment !== 'none') ||
    preview.conflicts.length > 0 ||
    preview.limitations.length > 0
  ) {
    throw new InstallApplyError('INSTALL_BLOCKED', 'The preview does not permit removal.');
  }
  const { home, root, targetDirectory } = await resolveApplyPaths(preview, options.homeDirectory);
  const { install, registered, ownership } = await inspectUninstall(home, root, options.runCodex);
  const removesMarketplace =
    preview.removesMarketplace ?? preview.hostActions.includes('remove-source');
  if (preview.deployment === 'none' && !install && preview.hostActions.length === 0) {
    return;
  }
  if (!install || preview.deployment !== 'remove') {
    throw new InstallApplyError('TARGET_UNOWNED', 'The plugin changed after removal preview.');
  }
  if (
    (removesMarketplace && ownership !== 'owned') ||
    (registered && !preview.hostActions.includes('uninstall-plugin')) ||
    (registered && removesMarketplace && !preview.hostActions.includes('remove-source'))
  ) {
    throw new InstallApplyError('SOURCE_CONFLICT', 'The source changed after removal preview.');
  }
  let step: InstallStep = 'uninstall-host';
  const recheck = async () => {
    await checkSameInstall(home, targetDirectory, install);
    await checkLocalMarketplace(root, removesMarketplace);
  };
  try {
    if (registered) {
      const actions: HostAction[] = ['uninstall-plugin'];
      if (removesMarketplace) {
        actions.push('remove-source');
      }
      await applyCodexHostActions(root, actions, options.runCodex, async (action) => {
        if (action === 'remove-source') {
          step = 'unregister-source';
        }
        await recheck();
      });
    }
    step = 'remove-files';
    await recheck();
    await rm(targetDirectory, { recursive: true });
    if (removesMarketplace) {
      await checkDirectoryPath(home, root);
      await checkLocalMarketplace(root, true);
      const manifest = resolveCodexMarketplaceManifest(root);
      await rm(manifest);
      for (const directory of [
        dirname(manifest),
        dirname(dirname(manifest)),
        dirname(targetDirectory),
        root,
      ]) {
        await removeEmptyDirectory(directory);
      }
    }
  } catch (cause) {
    throw await describeInstallFailure(step, home, targetDirectory, install, undefined, cause);
  }
}

async function removeEmptyDirectory(directory: string): Promise<void> {
  try {
    await rmdir(directory);
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !('code' in error) ||
      (error.code !== 'ENOTEMPTY' && error.code !== 'EEXIST' && error.code !== 'ENOENT')
    ) {
      throw error;
    }
  }
}
