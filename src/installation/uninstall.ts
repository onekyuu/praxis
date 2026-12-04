import { rm, rmdir } from 'node:fs/promises';
import { dirname } from 'node:path';

import { selectResources } from '../catalog.js';
import type { ClientId, HostAction, Result } from '../contracts.js';
import { installAdapter, hostRunner, pluginDirectory, type HostRunner } from './adapter.js';
import { InstallApplyError, type InstallStep } from './errors.js';
import {
  checkDirectoryPath,
  checkLocalMarketplace,
  checkSameInstall,
  describeInstallFailure,
  findOwnedInstall,
  resolveApplyPaths,
  resolveInstallPaths,
  updateInstallRecord,
  type OwnedInstall,
  type StatusOptions,
} from './local-state.js';
import { blockedPreview, buildInstallPreview, type InstallPreview } from './plan.js';

export async function previewUninstall(options: StatusOptions): Promise<Result<InstallPreview>> {
  const client = options.client ?? 'codex';
  const resolved = selectResources({ client });
  if (!resolved.ok) {
    return resolved;
  }
  const { home, root, targetDirectory } = await resolveInstallPaths(options.homeDirectory, client);
  try {
    const { install, registered, ownership, retainPlugin } = await inspectUninstall(
      client,
      home,
      root,
      hostRunner(client, options),
    );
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
      value: {
        ...preview,
        ...(install && {
          targetIdentity: { dev: install.target.dev, ino: install.target.ino },
          installedVersion: install.record.version,
        }),
        ...(retainPlugin && { deployment: 'none', clearsLocalFiles: false, retainsPlugin: true }),
        removesMarketplace: install !== undefined && ownership === 'owned',
      },
    };
  } catch (error) {
    return blockedPreview(resolved.value, targetDirectory, 'remove', error);
  }
}

interface UninstallState {
  readonly install: OwnedInstall | undefined;
  readonly ownership: 'owned' | 'shared';
  readonly registered: boolean;
  readonly retainPlugin?: boolean;
}

async function inspectUninstall(
  client: ClientId,
  home: string,
  root: string,
  run: HostRunner | undefined,
): Promise<UninstallState> {
  const adapter = installAdapter(client);
  const targetDirectory = pluginDirectory(root);
  const install = await findOwnedInstall(home, targetDirectory, client);
  const ownership = install ? await checkLocalMarketplace(root, client) : undefined;
  const registered = await adapter.registered(root, run);
  if (install && ownership) {
    await checkSameInstall(home, targetDirectory, install);
    if (ownership !== (await checkLocalMarketplace(root, client))) {
      throw new InstallApplyError('SOURCE_CONFLICT', 'The marketplace changed during inspection.');
    }
    const usage = 'sourceUsage' in adapter ? await adapter.sourceUsage(root, run) : 'exclusive';
    return {
      install,
      ownership: ownership === 'exclusive' && usage === 'exclusive' ? 'owned' : 'shared',
      registered,
      retainPlugin: usage === 'plugin-in-use',
    };
  }
  if (registered) {
    if (
      (await checkLocalMarketplace(root, client)) !== 'shared' ||
      (await adapter.installed(root, run)) !== null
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
  const client = preview.client;
  const adapter = installAdapter(client);
  const run = hostRunner(client, options);
  const { home, root, targetDirectory } = await resolveApplyPaths(preview, options.homeDirectory);
  const { install, registered, ownership, retainPlugin } = await inspectUninstall(
    client,
    home,
    root,
    hostRunner(client, options),
  );
  const removesMarketplace =
    preview.removesMarketplace ?? preview.hostActions.includes('remove-source');
  if (preview.deployment === 'none' && !install && preview.hostActions.length === 0) {
    return;
  }
  if (
    install &&
    preview.targetIdentity &&
    (preview.targetIdentity.dev !== install.target.dev ||
      preview.targetIdentity.ino !== install.target.ino ||
      preview.installedVersion !== install.record.version)
  ) {
    throw new InstallApplyError('INSTALL_PREVIEW_CHANGED', 'Preview removal again.');
  }
  if (!install || (preview.deployment !== 'remove' && !preview.retainsPlugin)) {
    throw new InstallApplyError('TARGET_UNOWNED', 'The plugin changed after removal preview.');
  }
  if (
    Boolean(preview.retainsPlugin) !== Boolean(retainPlugin) ||
    (removesMarketplace && ownership !== 'owned') ||
    (registered && !preview.hostActions.includes('uninstall-plugin')) ||
    (client !== 'pi' &&
      registered &&
      removesMarketplace &&
      !preview.hostActions.includes('remove-source'))
  ) {
    throw new InstallApplyError('SOURCE_CONFLICT', 'The source changed after removal preview.');
  }
  let step: InstallStep = 'uninstall-host';
  const recheck = async () => {
    await checkSameInstall(home, targetDirectory, install);
    await checkLocalMarketplace(root, client, removesMarketplace);
  };
  try {
    if (registered) {
      const actions: HostAction[] = ['uninstall-plugin'];
      if (client !== 'pi' && removesMarketplace) {
        actions.push('remove-source');
      }
      await adapter.apply(root, actions, run, async (action) => {
        if (action === 'remove-source') {
          step = 'unregister-source';
        }
        await recheck();
      });
    }
    if (retainPlugin) {
      if (install.record.status !== 'retained') {
        await recheck();
        await updateInstallRecord(targetDirectory, { ...install.record, status: 'retained' });
      }
      return;
    }
    step = 'remove-files';
    if ('sourceUsage' in adapter) {
      const usage = await adapter.sourceUsage(root, run);
      if (
        usage === 'plugin-in-use' ||
        (removesMarketplace && (usage !== 'exclusive' || (await adapter.registered(root, run))))
      ) {
        throw new InstallApplyError(
          'SOURCE_CONFLICT',
          'The Claude marketplace gained another consumer during removal.',
        );
      }
    }
    await recheck();
    await rm(targetDirectory, { recursive: true });
    if (removesMarketplace) {
      await checkDirectoryPath(home, root);
      await checkLocalMarketplace(root, client, true);
      const manifest = adapter.manifest(root);
      if (manifest) await rm(manifest);
      for (const directory of [
        ...(manifest ? [dirname(manifest)] : []),
        ...(client === 'codex' && manifest ? [dirname(dirname(manifest))] : []),
        dirname(targetDirectory),
        root,
      ]) {
        await removeEmptyDirectory(directory);
      }
    }
  } catch (cause) {
    throw await describeInstallFailure(
      step,
      client,
      home,
      targetDirectory,
      install,
      undefined,
      cause,
    );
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
