import type { Stats } from 'node:fs';
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  rmdir,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

import { GUIDANCE_RESOURCES, SKILL_RESOURCES, workflowResources } from './catalog.js';
import type {
  ClientId,
  EntryId,
  HostAction,
  ResolvedSelection,
  Result,
  Selection,
} from './contracts.js';
import {
  applyCodexHostActions,
  checkCodexInstallCommands,
  CODEX_MARKETPLACE_NAME,
  CodexHostError,
  CodexPackageError,
  codexPluginFiles,
  generateCodexPlugin,
  getCodexInstalledPlugin,
  inspectCodexMarketplace,
  isCodexMarketplaceRegistered,
  isCodexPluginAttached,
  readCodexPackageVersion,
  resolveCodexMarketplaceDirectory,
  resolveCodexMarketplaceManifest,
  resolveCodexPluginDirectory,
  validateCodexPackageResources,
} from './hosts/codex.js';

export type SelectResources = (selection: Selection) => Result<ResolvedSelection>;

export const selectResources: SelectResources = (selection) => {
  if (selection.client !== 'codex') {
    return {
      ok: false,
      error: {
        code: 'UNKNOWN_CLIENT',
        path: ['client'],
        message: '当前仅支持 Codex。',
      },
    };
  }

  const entries = Object.values(SKILL_RESOURCES)
    .map((resource) => resource.entry)
    .toSorted();
  const skillResources = entries.map((entry) => SKILL_RESOURCES[entry]);

  return {
    ok: true,
    value: {
      selection,
      entries,
      resources: [...GUIDANCE_RESOURCES, ...skillResources, ...workflowResources(entries)],
    },
  };
};

interface InstallPreviewPaths {
  readonly targetDirectory: string;
  readonly hostConfigPath: string;
}

interface PreviewState {
  readonly targetOwned: boolean;
  readonly source: 'absent' | 'owned' | 'foreign' | 'shared' | 'unknown';
  readonly limitations: readonly string[];
}

type PreviewConflict = 'TARGET_UNOWNED' | 'SOURCE_CONFLICT' | 'SHARED_SOURCE';

type InstallMaintenance =
  'initial-install' | 'replace-version' | 'repair-files' | 'retry-attachment' | 'unchanged';

export interface InstallPreview {
  readonly client: ClientId;
  readonly targetDirectory: string;
  readonly entries: readonly EntryId[];
  readonly resources: ResolvedSelection['resources'];
  readonly deployment: 'none' | 'create' | 'replace' | 'remove';
  readonly hostActions: readonly HostAction[];
  readonly limitations: readonly string[];
  readonly conflicts: readonly PreviewConflict[];
  readonly clearsLocalFiles: boolean;
  readonly removesMarketplace?: boolean;
  readonly candidateVersion?: string;
  readonly installedVersion?: string;
  readonly maintenance?: InstallMaintenance;
  readonly dependencyDetail?: string;
}

export async function previewInstall(
  selection: Selection,
  paths: InstallPreviewPaths,
  inspect: (paths: InstallPreviewPaths) => Promise<PreviewState>,
  operation: 'install' | 'remove' = 'install',
): Promise<Result<InstallPreview>> {
  const resolved = selectResources(selection);
  if (!resolved.ok) return resolved;

  const target = await statIfPresent(paths.targetDirectory);
  const { targetOwned, source, limitations } = await inspect(paths);
  const conflicts: PreviewConflict[] = [];

  if (target && (!target.isDirectory() || !targetOwned)) {
    conflicts.push('TARGET_UNOWNED');
  }

  if (source === 'foreign' || source === 'unknown') {
    conflicts.push('SOURCE_CONFLICT');
  }

  if (source === 'shared' && operation === 'install') {
    conflicts.push('SHARED_SOURCE');
  }

  return {
    ok: true,
    value: buildInstallPreview(
      resolved.value,
      paths.targetDirectory,
      target !== undefined,
      source,
      conflicts,
      limitations,
      operation,
    ),
  };
}

function buildInstallPreview(
  resolved: ResolvedSelection,
  targetDirectory: string,
  hasTarget: boolean,
  source: PreviewState['source'],
  conflicts: readonly PreviewConflict[],
  limitations: readonly string[],
  operation: 'install' | 'remove',
): InstallPreview {
  let deployment: InstallPreview['deployment'] = 'none';
  const hostActions: HostAction[] = [];

  if (conflicts.length === 0 && limitations.length === 0) {
    if (operation === 'remove') {
      if (hasTarget) deployment = 'remove';
      if (source === 'owned' || source === 'shared') hostActions.push('uninstall-plugin');
      if (source === 'owned') hostActions.push('remove-source');
    } else {
      deployment = hasTarget ? 'replace' : 'create';
      if (source === 'absent') hostActions.push('add-source');
      hostActions.push(hasTarget && source === 'owned' ? 'refresh-plugin' : 'install-plugin');
    }
  }

  return {
    client: resolved.selection.client,
    targetDirectory,
    entries: resolved.entries,
    resources: resolved.resources,
    deployment,
    hostActions,
    limitations,
    conflicts,
    clearsLocalFiles: deployment === 'replace' || deployment === 'remove',
  };
}

interface ApplyInstallOptions {
  readonly homeDirectory: string;
  readonly packageDirectory: string;
  readonly runCodex?: (args: readonly string[]) => Promise<string>;
}

type StatusOptions = Pick<ApplyInstallOptions, 'homeDirectory' | 'runCodex'>;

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
  const home = await realpath(options.homeDirectory);
  const root = resolveCodexMarketplaceDirectory(home);
  const targetDirectory = resolveCodexPluginDirectory(root);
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

interface InstallRecord {
  readonly client: ClientId;
  readonly version: string;
  readonly targetDirectory: string;
  readonly marketplaceName: string;
  readonly status: 'pending' | 'attached';
}

interface OwnedInstall {
  readonly record: InstallRecord;
  readonly target: Stats;
}

const INSTALL_RECORD_NAME = '.praxis-install.json';

export async function previewLocalInstall(
  selection: Selection,
  options: ApplyInstallOptions,
): Promise<Result<InstallPreview>> {
  const resolved = selectResources(selection);
  if (!resolved.ok) {
    return resolved;
  }
  const home = await realpath(options.homeDirectory);
  const root = resolveCodexMarketplaceDirectory(home);
  const targetDirectory = resolveCodexPluginDirectory(root);
  let candidateVersion: string | undefined;
  let installedVersion: string | undefined;
  try {
    const existing = await findOwnedInstall(home, targetDirectory);
    installedVersion = existing?.record.version;
    if (existing) {
      if ((await checkLocalMarketplace(root)) === 'shared') {
        return {
          ok: true,
          value: {
            ...buildInstallPreview(
              resolved.value,
              targetDirectory,
              true,
              'shared',
              ['SHARED_SOURCE'],
              [],
              'install',
            ),
            installedVersion,
          },
        };
      }
    } else {
      await checkNewMarketplace(home, root);
    }
    candidateVersion = await readCodexPackageVersion(options.packageDirectory);
    await validateCodexPackageResources(resolved.value.resources, options.packageDirectory);
    const registered = await isCodexMarketplaceRegistered(root, options.runCodex);
    if (!existing && registered) {
      throw new InstallApplyError(
        'SOURCE_CONFLICT',
        'The registered source ownership is unverified.',
      );
    }
    const base = buildInstallPreview(
      resolved.value,
      targetDirectory,
      existing !== undefined,
      registered ? 'owned' : 'absent',
      [],
      [],
      'install',
    );
    let maintenance: InstallMaintenance = 'initial-install';
    if (existing) {
      if (installedVersion !== candidateVersion) {
        maintenance = 'replace-version';
      } else if (!(await hasCompletePlugin(targetDirectory, resolved.value.resources))) {
        maintenance = 'repair-files';
      } else if (
        existing.record.status === 'attached' &&
        registered &&
        (await isCodexPluginAttached(root, candidateVersion, options.runCodex))
      ) {
        maintenance = 'unchanged';
      } else {
        maintenance = 'retry-attachment';
      }
    }
    const retainsFiles = maintenance === 'unchanged' || maintenance === 'retry-attachment';
    const preview: InstallPreview = {
      ...base,
      candidateVersion,
      installedVersion,
      maintenance,
      deployment: retainsFiles ? 'none' : base.deployment,
      hostActions: maintenance === 'unchanged' ? [] : base.hostActions,
      clearsLocalFiles: !retainsFiles && base.clearsLocalFiles,
    };
    await checkCodexInstallCommands(preview.hostActions, options.runCodex);
    return { ok: true, value: preview };
  } catch (error) {
    return blockedPreview(resolved.value, targetDirectory, 'install', error, {
      candidateVersion,
      installedVersion,
    });
  }
}

export async function previewUninstall(options: StatusOptions): Promise<Result<InstallPreview>> {
  const resolved = selectResources({ client: 'codex' });
  if (!resolved.ok) {
    return resolved;
  }
  const home = await realpath(options.homeDirectory);
  const root = resolveCodexMarketplaceDirectory(home);
  const targetDirectory = resolveCodexPluginDirectory(root);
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

function blockedPreview(
  selection: ResolvedSelection,
  targetDirectory: string,
  operation: 'install' | 'remove',
  error: unknown,
  versions: Pick<InstallPreview, 'candidateVersion' | 'installedVersion'> = {},
): Result<InstallPreview> {
  const conflicts: PreviewConflict[] = [];
  const limitations: string[] = [];
  let dependencyDetail: string | undefined;
  if (error instanceof InstallApplyError) {
    conflicts.push(error.code === 'SOURCE_CONFLICT' ? 'SOURCE_CONFLICT' : 'TARGET_UNOWNED');
  } else if (error instanceof CodexHostError) {
    if (error.code === 'SOURCE_CONFLICT') {
      conflicts.push('SOURCE_CONFLICT');
    } else {
      limitations.push(error.code);
      if (error.code === 'CODEX_CAPABILITY_UNAVAILABLE') dependencyDetail = error.message;
    }
  } else if (error instanceof CodexPackageError) {
    limitations.push(error.code);
    dependencyDetail = error.detail;
  } else {
    throw error;
  }
  return {
    ok: true,
    value: {
      ...buildInstallPreview(
        selection,
        targetDirectory,
        false,
        'absent',
        conflicts,
        limitations,
        operation,
      ),
      ...versions,
      ...(dependencyDetail === undefined ? {} : { dependencyDetail }),
    },
  };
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

async function checkLocalMarketplace(
  root: string,
  exclusive = false,
): Promise<'exclusive' | 'shared'> {
  const manifest = resolveCodexMarketplaceManifest(root);
  if (
    (await checkDirectoryPath(root, dirname(manifest))) === dirname(manifest) &&
    (await statIfPresent(manifest))?.isFile()
  ) {
    const ownership = await inspectCodexMarketplace(root, manifest);
    if (ownership === 'exclusive' || (!exclusive && ownership === 'shared')) {
      return ownership;
    }
  }
  throw new InstallApplyError('SOURCE_CONFLICT', 'The local marketplace could not be verified.');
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

async function resolveApplyPaths(preview: InstallPreview, homeDirectory: string) {
  const marketplace = resolveCodexMarketplaceDirectory(resolve(homeDirectory));
  const home = await realpath(homeDirectory);
  const root = resolveCodexMarketplaceDirectory(home);
  const targetDirectory = resolveCodexPluginDirectory(root);
  const previewTarget = resolve(preview.targetDirectory);
  if (
    previewTarget !== resolveCodexPluginDirectory(marketplace) &&
    previewTarget !== targetDirectory
  ) {
    throw new InstallApplyError('INVALID_TARGET', 'The target is outside the Praxis install path.');
  }
  if (preview.client !== 'codex') {
    throw new InstallApplyError('UNKNOWN_CLIENT', '当前仅支持 Codex。');
  }
  return { home, root, targetDirectory };
}

type InstallStep =
  | 'generate'
  | 'publish'
  | 'attach'
  | 'record-attachment'
  | 'uninstall-host'
  | 'unregister-source'
  | 'remove-files';
type InstallRemaining = {
  readonly targetDirectory: string;
  readonly deployment: 'absent' | 'previous' | 'pending' | 'attached' | 'unverified';
  readonly backupDirectory?: string;
};

export class InstallationFailure extends Error {
  readonly code: string;
  readonly action: CodexHostError['action'] | undefined;
  readonly nextAction: 'retry-install' | 'retry-uninstall' | 'restore-backup' | 'inspect-target';

  constructor(
    readonly step: InstallStep,
    readonly remaining: InstallRemaining,
    cause: unknown,
  ) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`Installation failed at ${step}: ${reason}`, { cause });
    this.name = 'InstallationFailure';
    this.code =
      cause instanceof Error && 'code' in cause && typeof cause.code === 'string'
        ? cause.code
        : 'INSTALL_FAILED';
    this.action = cause instanceof CodexHostError ? cause.action : undefined;
    if (remaining.backupDirectory) {
      this.nextAction = 'restore-backup';
    } else if (remaining.deployment === 'unverified' || this.code === 'SOURCE_CONFLICT') {
      this.nextAction = 'inspect-target';
    } else if (
      step === 'uninstall-host' ||
      step === 'unregister-source' ||
      step === 'remove-files'
    ) {
      this.nextAction = 'retry-uninstall';
    } else {
      this.nextAction = 'retry-install';
    }
  }
}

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
  if (existing) {
    await checkLocalMarketplace(root, true);
  } else {
    await checkNewMarketplace(home, root);
  }

  const expectedSource = existing !== undefined && !preview.hostActions.includes('add-source');
  const hostActions: readonly HostAction[] = expectedSource
    ? ['refresh-plugin']
    : ['add-source', 'install-plugin'];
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
    if (
      existing.record.version === version &&
      (await hasCompletePlugin(targetDirectory, selected.value.resources))
    ) {
      if (
        existing.record.status === 'attached' &&
        expectedSource &&
        (await isCodexPluginAttached(root, version, options.runCodex))
      ) {
        return;
      }
      if (unchanged) {
        throw new InstallApplyError('INSTALL_PREVIEW_CHANGED', 'Preview installation again.');
      }
      let step: InstallStep = 'attach';
      try {
        await checkPublicationTarget(home, root, existing);
        await applyCodexHostActions(root, hostActions, options.runCodex);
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
    await applyCodexHostActions(root, hostActions, options.runCodex);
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

async function describeInstallFailure(
  step: InstallStep,
  home: string,
  targetDirectory: string,
  previous: OwnedInstall | undefined,
  backup: string | undefined,
  cause: unknown,
): Promise<InstallationFailure> {
  let deployment: InstallRemaining['deployment'];
  try {
    const current = await findOwnedInstall(home, targetDirectory);
    if (!current) {
      deployment = 'absent';
    } else if (
      previous?.target.dev === current.target.dev &&
      previous.target.ino === current.target.ino
    ) {
      deployment = 'previous';
    } else {
      deployment = current.record.status;
    }
  } catch {
    deployment = 'unverified';
  }
  let backupDirectory: string | undefined;
  if (backup) {
    const backupParent = dirname(backup);
    if (
      (await checkDirectoryPath(home, backupParent).catch(() => undefined)) === backupParent &&
      (await statIfPresent(backup).catch(() => undefined))?.isDirectory()
    ) {
      backupDirectory = backup;
    }
  }
  return new InstallationFailure(
    step,
    { targetDirectory, deployment, ...(backupDirectory && { backupDirectory }) },
    cause,
  );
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

async function checkSameInstall(
  home: string,
  targetDirectory: string,
  existing: OwnedInstall,
): Promise<void> {
  const current = await readOwnedInstall(home, targetDirectory);
  if (
    current.target.dev !== existing.target.dev ||
    current.target.ino !== existing.target.ino ||
    current.record.version !== existing.record.version ||
    current.record.status !== existing.record.status
  ) {
    throw new InstallApplyError('TARGET_UNOWNED', 'The owned plugin changed after confirmation.');
  }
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

async function readOwnedInstall(home: string, targetDirectory: string): Promise<OwnedInstall> {
  const existing = await findOwnedInstall(home, targetDirectory);
  if (!existing) {
    throw new InstallApplyError('TARGET_UNOWNED', 'The owned plugin is missing.');
  }
  return existing;
}

async function findOwnedInstall(
  home: string,
  targetDirectory: string,
): Promise<OwnedInstall | undefined> {
  const parent = dirname(targetDirectory);
  const target =
    (await checkDirectoryPath(home, parent)) === parent
      ? await statIfPresent(targetDirectory)
      : undefined;
  if (!target) {
    return undefined;
  }
  if (!target.isDirectory()) {
    throw new InstallApplyError('INVALID_TARGET', `Unsafe install path: ${targetDirectory}`);
  }
  const recordPath = join(targetDirectory, INSTALL_RECORD_NAME);
  if (!(await statIfPresent(recordPath))?.isFile()) {
    throw new InstallApplyError('TARGET_UNOWNED', 'The plugin has no regular ownership record.');
  }

  const json = await readFile(recordPath, 'utf8');
  let record: unknown;
  try {
    record = JSON.parse(json);
  } catch (cause) {
    throw new InstallApplyError('TARGET_UNOWNED', 'The plugin ownership record is invalid.', {
      cause,
    });
  }
  if (
    typeof record !== 'object' ||
    record === null ||
    !('client' in record) ||
    record.client !== 'codex' ||
    !('targetDirectory' in record) ||
    record.targetDirectory !== targetDirectory ||
    !('marketplaceName' in record) ||
    record.marketplaceName !== CODEX_MARKETPLACE_NAME ||
    !('version' in record) ||
    typeof record.version !== 'string' ||
    record.version.length === 0 ||
    !('status' in record) ||
    (record.status !== 'pending' && record.status !== 'attached')
  ) {
    throw new InstallApplyError('TARGET_UNOWNED', 'The plugin ownership record does not match.');
  }
  const ownedRecord: InstallRecord = {
    client: record.client,
    targetDirectory: record.targetDirectory,
    marketplaceName: record.marketplaceName,
    version: record.version,
    status: record.status,
  };
  return { record: ownedRecord, target };
}

async function hasCompletePlugin(
  targetDirectory: string,
  resources: ResolvedSelection['resources'],
): Promise<boolean> {
  for (const path of codexPluginFiles(resources)) {
    const file = join(targetDirectory, path);
    if (
      (await checkDirectoryPath(targetDirectory, dirname(file))) !== dirname(file) ||
      !(await statIfPresent(file))?.isFile()
    ) {
      return false;
    }
  }
  return true;
}

class InstallApplyError extends Error {
  constructor(
    readonly code:
      | 'INSTALL_BLOCKED'
      | 'INSTALL_PREVIEW_CHANGED'
      | 'INVALID_TARGET'
      | 'TARGET_UNOWNED'
      | 'SOURCE_CONFLICT'
      | 'UNKNOWN_CLIENT',
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'InstallApplyError';
  }
}

async function writeInstallRecord(directory: string, record: InstallRecord): Promise<void> {
  await writeFile(join(directory, INSTALL_RECORD_NAME), JSON.stringify(record, null, 2) + '\n');
}

async function markInstallAttached(
  target: string,
  record: InstallRecord,
  stage?: string,
): Promise<void> {
  const directory = stage ?? (await mkdtemp(join(dirname(target), '.praxis-record-')));
  try {
    await writeInstallRecord(directory, { ...record, status: 'attached' });
    await rename(join(directory, INSTALL_RECORD_NAME), join(target, INSTALL_RECORD_NAME));
  } finally {
    if (!stage) {
      await rm(directory, { recursive: true, force: true });
    }
  }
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

async function statIfPresent(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

async function checkDirectoryPath(root: string, destination: string): Promise<string> {
  let existingParent = root;
  if (root === destination) {
    return existingParent;
  }
  for (const segment of relative(root, destination).split(sep)) {
    const path = join(existingParent, segment);
    const entry = await statIfPresent(path);
    if (!entry) {
      break;
    }
    if (!entry.isDirectory()) {
      throw new InstallApplyError('INVALID_TARGET', `Unsafe install path: ${path}`);
    }
    existingParent = path;
  }
  return existingParent;
}

async function checkNewMarketplace(home: string, marketplace: string): Promise<string> {
  const existingParent = await checkDirectoryPath(home, resolveCodexPluginDirectory(marketplace));
  if (await statIfPresent(marketplace)) {
    throw new InstallApplyError('TARGET_UNOWNED', 'The marketplace appeared after preview.');
  }
  return existingParent;
}
