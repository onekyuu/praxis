import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

import { selectResources } from '../catalog.js';
import {
  applyCodexHostActions,
  CODEX_MARKETPLACE_NAME,
  CodexHostError,
  generateCodexPlugin,
  isCodexPluginAttached,
  isCodexMarketplaceRegistered,
  readCodexPackageVersion,
  resolveCodexPluginDirectory,
} from '../hosts/codex.js';
import { InstallApplyError, type InstallStep } from './errors.js';
import { getInstallHostStatus, type InstallHostStatus } from './host-status.js';
import {
  checkDirectoryPath,
  checkLocalMarketplace,
  checkNewMarketplace,
  checkSameInstall,
  describeInstallFailure,
  markInstallAttached,
  readOwnedInstall,
  resolveApplyPaths,
  statIfPresent,
  writeInstallRecord,
  type ApplyInstallOptions,
  type InstallRecord,
  type OwnedInstall,
} from './local-state.js';
import { inspectInstallMaintenance, planInstallHostActions, type InstallPreview } from './plan.js';

export async function applyInstall(
  preview: InstallPreview,
  options: ApplyInstallOptions,
): Promise<void> {
  const publishes = preview.deployment === 'create' || preview.deployment === 'replace';
  const unchanged = preview.deployment === 'none' && preview.maintenance === 'unchanged';
  const retryAttachment =
    preview.deployment === 'none' && preview.maintenance === 'retry-attachment';
  if (
    (!publishes && !unchanged && !retryAttachment) ||
    preview.conflicts.length > 0 ||
    preview.limitations.length > 0
  ) {
    throw new InstallApplyError('INSTALL_BLOCKED', 'The preview does not permit installation.');
  }

  const { home, root, targetDirectory } = await resolveApplyPaths(preview, options.homeDirectory);
  const selected = selectResources({ client: preview.client });
  if (!selected.ok) {
    throw new InstallApplyError(selected.error.code, selected.error.message);
  }

  const existing =
    preview.deployment === 'replace' || unchanged || retryAttachment
      ? await readOwnedInstall(home, targetDirectory)
      : undefined;
  if (
    (preview.candidateVersion !== undefined &&
      preview.installedVersion !== existing?.record.version) ||
    (preview.targetIdentity &&
      (preview.targetIdentity.dev !== existing?.target.dev ||
        preview.targetIdentity.ino !== existing?.target.ino))
  ) {
    throw new InstallApplyError('INSTALL_PREVIEW_CHANGED', 'Preview installation again.');
  }
  if (existing) {
    await checkLocalMarketplace(root, true);
  } else {
    await checkNewMarketplace(home, root);
  }

  const expectedSource = existing !== undefined && !preview.hostActions.includes('add-source');
  const hostActions = planInstallHostActions(
    existing !== undefined,
    expectedSource ? 'owned' : 'absent',
  );
  await checkInstallSource(root, expectedSource, options.runCodex);
  const stagingParent = await checkPublicationTarget(home, root, existing);
  if (existing) {
    const version = await readCodexPackageVersion(options.packageDirectory).catch(
      async (cause: unknown) => {
        throw await describeInstallFailure(
          'generate',
          home,
          targetDirectory,
          existing,
          undefined,
          cause,
        );
      },
    );
    checkConfirmedCandidate(preview, version);
    const maintenance = await inspectInstallMaintenance(existing.record, {
      root,
      candidateVersion: version,
      resources: selected.value.resources,
      registered: expectedSource,
      runCodex: options.runCodex,
    });
    if (maintenance === 'unchanged') {
      return;
    }
    if (maintenance === 'retry-attachment') {
      if (unchanged) {
        throw new InstallApplyError('INSTALL_PREVIEW_CHANGED', 'Preview installation again.');
      }
      let step: InstallStep = 'attach';
      try {
        await applyCodexHostActions(root, hostActions, options.runCodex, async () => {
          await checkPublicationTarget(home, root, existing);
        });
        await verifyAttachedVersion(root, version, options);
        if (existing.record.status === 'pending') {
          step = 'record-attachment';
          await checkSameInstall(home, targetDirectory, existing);
          await markInstallAttached(targetDirectory, existing.record);
        }
      } catch (cause) {
        throw await describeInstallFailure(
          step,
          home,
          targetDirectory,
          undefined,
          undefined,
          cause,
          await inspectHostAfterFailure(root, options.runCodex),
        );
      }
      return;
    }
  }
  if (!publishes) {
    throw new InstallApplyError('INSTALL_PREVIEW_CHANGED', 'Preview installation again.');
  }

  let stagingDirectory: string | undefined;
  let backup: string | undefined;
  let step: InstallStep = 'generate';
  let published = false;
  try {
    stagingDirectory = await mkdtemp(join(stagingParent, '.praxis-stage-'));
    backup = join(stagingDirectory, 'previous-plugin');
    const stagedMarketplace = join(stagingDirectory, 'marketplace');
    const version = await generateCodexPlugin(
      selected.value.resources,
      stagedMarketplace,
      options.packageDirectory,
    );
    checkConfirmedCandidate(preview, version);
    const record: InstallRecord = {
      client: preview.client,
      version,
      targetDirectory,
      marketplaceName: CODEX_MARKETPLACE_NAME,
      status: 'pending',
    };
    const stagedPlugin = resolveCodexPluginDirectory(stagedMarketplace);
    await writeInstallRecord(stagedPlugin, record);

    step = 'publish';
    await checkPublicationTarget(home, root, existing);
    await checkInstallSource(root, expectedSource, options.runCodex);
    const existingParent = await checkPublicationTarget(home, root, existing);
    if (existing) {
      await replacePlugin(stagedPlugin, targetDirectory, backup);
    } else {
      await createInstallParents(existingParent, dirname(root));
      await checkNewMarketplace(home, root);
      await rename(stagedMarketplace, root);
    }

    published = true;
    step = 'attach';
    const current = await readOwnedInstall(home, targetDirectory);
    await applyCodexHostActions(root, hostActions, options.runCodex, async () => {
      await checkPublicationTarget(home, root, current);
    });
    await verifyAttachedVersion(root, version, options);
    step = 'record-attachment';
    await checkSameInstall(home, targetDirectory, current);
    await markInstallAttached(targetDirectory, record, stagingDirectory);
  } catch (cause) {
    throw await describeInstallFailure(
      step,
      home,
      targetDirectory,
      published ? undefined : existing,
      backup,
      cause,
      published ? await inspectHostAfterFailure(root, options.runCodex) : undefined,
    );
  } finally {
    if (
      stagingDirectory &&
      (await checkDirectoryPath(home, dirname(stagingDirectory)).catch(() => undefined)) ===
        dirname(stagingDirectory) &&
      (!backup || !(await statIfPresent(backup)))
    ) {
      await rm(stagingDirectory, { recursive: true, force: true });
    }
  }
}

async function verifyAttachedVersion(root: string, version: string, options: ApplyInstallOptions) {
  if (options.verifyAttachment && !(await isCodexPluginAttached(root, version, options.runCodex))) {
    throw new CodexHostError(
      'INVALID_HOST_RESPONSE',
      'list-plugins',
      'Codex did not report the enabled candidate plugin version.',
    );
  }
}

async function inspectHostAfterFailure(
  root: string,
  runCodex: ApplyInstallOptions['runCodex'],
): Promise<InstallHostStatus> {
  return getInstallHostStatus(root, runCodex).catch((error: unknown) => ({
    state:
      error instanceof CodexHostError && error.code === 'SOURCE_CONFLICT'
        ? 'source-conflict'
        : 'not-checked',
  }));
}

function checkConfirmedCandidate(preview: InstallPreview, version: string): void {
  if (preview.candidateVersion !== undefined && preview.candidateVersion !== version) {
    throw new InstallApplyError('INSTALL_PREVIEW_CHANGED', 'Preview installation again.');
  }
}

async function checkInstallSource(
  root: string,
  expected: boolean,
  runCodex: ApplyInstallOptions['runCodex'],
): Promise<void> {
  if ((await isCodexMarketplaceRegistered(root, runCodex)) !== expected) {
    throw new InstallApplyError(
      'SOURCE_CONFLICT',
      'The marketplace registration changed after preview.',
    );
  }
}

async function checkPublicationTarget(
  home: string,
  root: string,
  existing: OwnedInstall | undefined,
): Promise<string> {
  if (!existing) {
    return checkNewMarketplace(home, root);
  }
  await checkSameInstall(home, resolveCodexPluginDirectory(root), existing);
  await checkLocalMarketplace(root, true);
  return dirname(root);
}

async function replacePlugin(staged: string, target: string, backup: string): Promise<void> {
  await rename(target, backup);
  try {
    await rename(staged, target);
  } catch (error) {
    try {
      await rename(backup, target);
    } catch (restoreError) {
      throw new AggregateError(
        [error, restoreError],
        `Could not publish or restore the plugin. The previous plugin is at ${backup}.`,
      );
    }
    throw error;
  }
  await rm(backup, { recursive: true, force: true });
}

async function createInstallParents(parent: string, destination: string): Promise<void> {
  if (parent === destination) {
    return;
  }
  let current = parent;
  for (const segment of relative(parent, destination).split(sep)) {
    current = join(current, segment);
    await mkdir(current);
  }
}
