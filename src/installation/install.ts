import { mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

import { marketplaceName } from '../distribution.js';
import { selectResources } from '../catalog.js';
import type { ClientId } from '../contracts.js';
import { readPackageVersion } from '../hosts/plugin-content.js';
import {
  installAdapter,
  hostRunner,
  isHostError,
  pluginDirectory,
  type HostRunner,
} from './adapter.js';
import { PiHostError } from '../hosts/pi.js';
import { CodexHostError } from '../hosts/codex.js';
import { ClaudeCodeHostError } from '../hosts/claude-code-lifecycle.js';
import { InstallApplyError, type InstallStep } from './errors.js';
import { getInstallHostStatus, type InstallHostStatus } from './host-status.js';
import {
  checkDirectoryPath,
  checkLocalMarketplace,
  checkNewMarketplace,
  checkSameInstall,
  describeInstallFailure,
  hasPluginFiles,
  updateInstallRecord,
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
): Promise<{ readonly hookDefinitionsChanged: boolean }> {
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
  const client = preview.client;
  const adapter = installAdapter(client);
  const run = hostRunner(client, options);
  const selected = selectResources({ client: preview.client });
  if (!selected.ok) {
    throw new InstallApplyError(selected.error.code, selected.error.message);
  }

  const existing =
    preview.deployment === 'replace' || unchanged || retryAttachment
      ? await readOwnedInstall(home, targetDirectory, client)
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
    await checkLocalMarketplace(root, client, true);
  } else {
    await checkNewMarketplace(home, root);
  }

  const registrationAction = client === 'pi' ? 'install-plugin' : 'add-source';
  const expectedSource =
    existing !== undefined && !preview.hostActions.includes(registrationAction);
  const hostActions = planInstallHostActions(
    client,
    existing !== undefined,
    expectedSource ? 'owned' : 'absent',
  );
  await checkInstallSource(client, root, expectedSource, run);
  const stagingParent = await checkPublicationTarget(client, home, root, existing);
  if (existing) {
    const version = await readPackageVersion(options.packageDirectory).catch(
      async (cause: unknown) => {
        throw await describeInstallFailure(
          'generate',
          client,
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
      run,
    });
    if (maintenance === 'unchanged') {
      return { hookDefinitionsChanged: false };
    }
    if (maintenance === 'retry-attachment') {
      if (unchanged) {
        throw new InstallApplyError('INSTALL_PREVIEW_CHANGED', 'Preview installation again.');
      }
      let step: InstallStep = 'attach';
      try {
        await adapter.apply(root, hostActions, run, async () => {
          await checkPublicationTarget(client, home, root, existing);
        });
        await verifyAttachedVersion(client, root, version, options);
        if (existing.record.status !== 'attached') {
          step = 'record-attachment';
          await checkSameInstall(home, targetDirectory, existing);
          await updateInstallRecord(targetDirectory, { ...existing.record, status: 'attached' });
        }
      } catch (cause) {
        throw await describeInstallFailure(
          step,
          client,
          home,
          targetDirectory,
          undefined,
          undefined,
          cause,
          await inspectHostAfterFailure(client, root, run),
        );
      }
      return { hookDefinitionsChanged: false };
    }
  }
  if (!publishes) {
    throw new InstallApplyError('INSTALL_PREVIEW_CHANGED', 'Preview installation again.');
  }

  let stagingDirectory: string | undefined;
  let backup: string | undefined;
  let step: InstallStep = 'generate';
  let published = false;
  let hookDefinitionsChanged = false;
  try {
    stagingDirectory = await mkdtemp(join(stagingParent, '.praxis-stage-'));
    backup = join(stagingDirectory, 'previous-plugin');
    const stagedMarketplace = join(stagingDirectory, 'marketplace');
    const version = await adapter.generate(
      selected.value.resources,
      stagedMarketplace,
      options.packageDirectory,
    );
    checkConfirmedCandidate(preview, version);
    const record: InstallRecord = {
      client: preview.client,
      version,
      targetDirectory,
      marketplaceName,
      status: 'pending',
    };
    const stagedPlugin = pluginDirectory(stagedMarketplace);
    await writeInstallRecord(stagedPlugin, record);
    if (client === 'codex' && existing) {
      const previousDefinition = (await hasPluginFiles(targetDirectory, ['hooks/hooks.json']))
        ? await readFile(join(targetDirectory, 'hooks', 'hooks.json')).catch(() => undefined)
        : undefined;
      const currentDefinition = await readFile(join(stagedPlugin, 'hooks', 'hooks.json'));
      hookDefinitionsChanged = !previousDefinition?.equals(currentDefinition);
    }

    step = 'publish';
    await checkPublicationTarget(client, home, root, existing);
    await checkInstallSource(client, root, expectedSource, run);
    const existingParent = await checkPublicationTarget(client, home, root, existing);
    if (existing) {
      await replacePlugin(stagedPlugin, targetDirectory, backup);
    } else {
      await createInstallParents(existingParent, dirname(root));
      await checkNewMarketplace(home, root);
      await rename(stagedMarketplace, root);
    }

    published = true;
    step = 'attach';
    const current = await readOwnedInstall(home, targetDirectory, client);
    await adapter.apply(root, hostActions, run, async () => {
      await checkPublicationTarget(client, home, root, current);
    });
    await verifyAttachedVersion(client, root, version, options);
    step = 'record-attachment';
    await checkSameInstall(home, targetDirectory, current);
    await updateInstallRecord(targetDirectory, { ...record, status: 'attached' }, stagingDirectory);
  } catch (cause) {
    throw await describeInstallFailure(
      step,
      client,
      home,
      targetDirectory,
      published ? undefined : existing,
      backup,
      cause,
      published ? await inspectHostAfterFailure(client, root, run) : undefined,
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
  return { hookDefinitionsChanged };
}

async function verifyAttachedVersion(
  client: ClientId,
  root: string,
  version: string,
  options: ApplyInstallOptions,
) {
  if (
    (options.verifyAttachment || client !== 'codex') &&
    !(await installAdapter(client).attached(root, version, hostRunner(client, options)))
  ) {
    if (client === 'pi')
      throw new PiHostError(
        'INVALID_HOST_RESPONSE',
        'list-plugins',
        'Pi did not register the published package.',
      );
    const ErrorType = client === 'codex' ? CodexHostError : ClaudeCodeHostError;
    throw new ErrorType(
      'INVALID_HOST_RESPONSE',
      'list-plugins',
      'The host did not report the enabled candidate plugin version.',
    );
  }
}

async function inspectHostAfterFailure(
  client: ClientId,
  root: string,
  run: HostRunner | undefined,
): Promise<InstallHostStatus> {
  return getInstallHostStatus(client, root, run).catch((error: unknown) => ({
    state:
      isHostError(error) && error.code === 'SOURCE_CONFLICT' ? 'source-conflict' : 'not-checked',
  }));
}

function checkConfirmedCandidate(preview: InstallPreview, version: string): void {
  if (preview.candidateVersion !== undefined && preview.candidateVersion !== version) {
    throw new InstallApplyError('INSTALL_PREVIEW_CHANGED', 'Preview installation again.');
  }
}

async function checkInstallSource(
  client: ClientId,
  root: string,
  expected: boolean,
  run: HostRunner | undefined,
): Promise<void> {
  if ((await installAdapter(client).registered(root, run)) !== expected) {
    throw new InstallApplyError(
      'SOURCE_CONFLICT',
      'The marketplace registration changed after preview.',
    );
  }
}

async function checkPublicationTarget(
  client: ClientId,
  home: string,
  root: string,
  existing: OwnedInstall | undefined,
): Promise<string> {
  if (!existing) {
    return checkNewMarketplace(home, root);
  }
  await checkSameInstall(home, pluginDirectory(root), existing);
  await checkLocalMarketplace(root, client, true);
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
