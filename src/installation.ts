import type { Stats } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

import { GUIDANCE_RESOURCES, SKILL_RESOURCES } from './catalog.js';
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
  CODEX_MARKETPLACE_NAME,
  CodexHostError,
  codexPluginFiles,
  generateCodexPlugin,
  getCodexInstalledPlugin,
  isCodexMarketplaceRegistered,
  isCodexPluginAttached,
  isExclusiveCodexMarketplace,
  readCodexPackageVersion,
  resolveCodexMarketplaceDirectory,
  resolveCodexMarketplaceManifest,
  resolveCodexPluginDirectory,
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
      resources: [...GUIDANCE_RESOURCES, ...skillResources],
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

  let deployment: InstallPreview['deployment'] = 'none';
  const hostActions: HostAction[] = [];

  if (conflicts.length === 0 && limitations.length === 0) {
    if (operation === 'remove') {
      if (target) deployment = 'remove';
      if (source === 'owned' || source === 'shared') hostActions.push('uninstall-plugin');
      if (source === 'owned') hostActions.push('remove-source');
    } else {
      deployment = target ? 'replace' : 'create';
      if (source === 'absent') hostActions.push('add-source');
      hostActions.push(target && source === 'owned' ? 'refresh-plugin' : 'install-plugin');
    }
  }

  return {
    ok: true,
    value: {
      client: selection.client,
      targetDirectory: paths.targetDirectory,
      entries: resolved.value.entries,
      resources: resolved.value.resources,
      deployment,
      hostActions,
      limitations,
      conflicts,
      clearsLocalFiles: deployment === 'replace' || deployment === 'remove',
    },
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
      await checkOwnedMarketplace(root);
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

export async function applyInstall(
  preview: InstallPreview,
  options: ApplyInstallOptions,
): Promise<void> {
  if (
    (preview.deployment !== 'create' && preview.deployment !== 'replace') ||
    preview.conflicts.length > 0 ||
    preview.limitations.length > 0
  ) {
    throw new InstallApplyError('INSTALL_BLOCKED', 'The preview does not permit installation.');
  }

  const marketplace = resolveCodexMarketplaceDirectory(resolve(options.homeDirectory));
  if (resolve(preview.targetDirectory) !== resolveCodexPluginDirectory(marketplace)) {
    throw new InstallApplyError('INVALID_TARGET', 'The target is outside the Praxis install path.');
  }

  const home = await realpath(options.homeDirectory);
  const root = resolveCodexMarketplaceDirectory(home);
  const selected = selectResources({ client: preview.client });
  if (!selected.ok) {
    throw new InstallApplyError(selected.error.code, selected.error.message);
  }

  const targetDirectory = resolveCodexPluginDirectory(root);
  const existing =
    preview.deployment === 'replace' ? await readOwnedInstall(home, targetDirectory) : undefined;
  if (existing) {
    await checkOwnedMarketplace(root);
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
    const version = await readCodexPackageVersion(options.packageDirectory);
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
      await checkPublicationTarget(home, root, existing);
      await applyCodexHostActions(root, hostActions, options.runCodex);
      if (existing.record.status === 'pending') {
        await checkSameInstall(home, targetDirectory, existing);
        await markInstallAttached(targetDirectory, existing.record);
      }
      return;
    }
  }

  const stagingDirectory = await mkdtemp(join(stagingParent, '.praxis-stage-'));
  const backup = join(stagingDirectory, 'previous-plugin');
  try {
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

    const published = await readOwnedInstall(home, targetDirectory);
    await applyCodexHostActions(root, hostActions, options.runCodex);
    await checkSameInstall(home, targetDirectory, published);
    await markInstallAttached(targetDirectory, record, stagingDirectory);
  } finally {
    if (!(await statIfPresent(backup))) {
      await rm(stagingDirectory, { recursive: true, force: true });
    }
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
  await checkOwnedMarketplace(root);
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

async function checkOwnedMarketplace(root: string): Promise<void> {
  const manifest = resolveCodexMarketplaceManifest(root);
  if (
    (await checkDirectoryPath(root, dirname(manifest))) !== dirname(manifest) ||
    !(await statIfPresent(manifest))?.isFile() ||
    !(await isExclusiveCodexMarketplace(manifest))
  ) {
    throw new InstallApplyError(
      'SOURCE_CONFLICT',
      'The local marketplace is not exclusive to Praxis.',
    );
  }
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
