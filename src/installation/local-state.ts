import { marketplaceName } from '../distribution.js';
import type { Stats } from 'node:fs';
import { lstat, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

import { isClientId, type ClientId, type ResolvedSelection } from '../contracts.js';
import { installAdapter, pluginDirectory, type HostRunner } from './adapter.js';
import { inspectMarketplace } from '../hosts/marketplace.js';
import {
  InstallApplyError,
  InstallationFailure,
  type InstallRemaining,
  type InstallStep,
} from './errors.js';
import type { InstallHostStatus } from './host-status.js';

export interface ApplyInstallOptions {
  readonly homeDirectory: string;
  readonly packageDirectory: string;
  readonly runPi?: HostRunner;
  readonly runCodex?: HostRunner;
  readonly runClaude?: HostRunner;
  readonly verifyAttachment?: boolean;
  readonly readHookState?: () => Promise<'available' | 'pending-trust' | 'disabled' | 'unknown'>;
  readonly cwd?: string;
}

export type StatusOptions = Pick<
  ApplyInstallOptions,
  'homeDirectory' | 'runCodex' | 'runClaude' | 'runPi' | 'readHookState' | 'cwd'
> & { readonly client?: ClientId };

export interface InstallRecord {
  readonly client: ClientId;
  readonly version: string;
  readonly targetDirectory: string;
  readonly marketplaceName: string;
  readonly status: 'pending' | 'attached' | 'retained';
}

export interface OwnedInstall {
  readonly record: InstallRecord;
  readonly target: Stats;
}

const INSTALL_RECORD_NAME = '.praxis-install.json';

export async function resolveInstallPaths(homeDirectory: string, client: ClientId) {
  const home = await realpath(homeDirectory);
  const root = installAdapter(client).marketplace(home);
  return { home, root, targetDirectory: pluginDirectory(root) };
}

export async function resolveApplyPaths(
  preview: { readonly targetDirectory: string; readonly client: ClientId },
  homeDirectory: string,
) {
  if (!isClientId(preview.client)) {
    throw new InstallApplyError('UNKNOWN_CLIENT', 'Unknown client.');
  }
  const marketplace = installAdapter(preview.client).marketplace(resolve(homeDirectory));
  const paths = await resolveInstallPaths(homeDirectory, preview.client);
  const previewTarget = resolve(preview.targetDirectory);
  if (previewTarget !== pluginDirectory(marketplace) && previewTarget !== paths.targetDirectory) {
    throw new InstallApplyError('INVALID_TARGET', 'The target is outside the Praxis install path.');
  }
  return paths;
}

export async function checkLocalMarketplace(
  root: string,
  client: ClientId,
  exclusive = false,
): Promise<'exclusive' | 'shared'> {
  const manifest = installAdapter(client).manifest(root);
  // Direct packages have no separately registered marketplace. Ownership is checked on the package.
  if (!manifest) return 'exclusive';
  if (
    (await checkDirectoryPath(root, dirname(manifest))) === dirname(manifest) &&
    (await statIfPresent(manifest))?.isFile()
  ) {
    const ownership = await inspectMarketplace(root, manifest, client);
    if (ownership === 'exclusive' || (!exclusive && ownership === 'shared')) {
      return ownership;
    }
  }
  throw new InstallApplyError('SOURCE_CONFLICT', 'The local marketplace could not be verified.');
}

export async function checkSameInstall(
  home: string,
  targetDirectory: string,
  existing: OwnedInstall,
): Promise<void> {
  const current = await readOwnedInstall(home, targetDirectory, existing.record.client);
  if (
    current.target.dev !== existing.target.dev ||
    current.target.ino !== existing.target.ino ||
    current.record.version !== existing.record.version ||
    current.record.status !== existing.record.status
  ) {
    throw new InstallApplyError('TARGET_UNOWNED', 'The owned plugin changed after confirmation.');
  }
}

export async function readOwnedInstall(
  home: string,
  targetDirectory: string,
  client: ClientId,
): Promise<OwnedInstall> {
  const existing = await findOwnedInstall(home, targetDirectory, client);
  if (!existing) {
    throw new InstallApplyError('TARGET_UNOWNED', 'The owned plugin is missing.');
  }
  return existing;
}

export async function findOwnedInstall(
  home: string,
  targetDirectory: string,
  client: ClientId,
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
    record.client !== client ||
    !('targetDirectory' in record) ||
    record.targetDirectory !== targetDirectory ||
    !('marketplaceName' in record) ||
    record.marketplaceName !== marketplaceName ||
    !('version' in record) ||
    typeof record.version !== 'string' ||
    record.version.length === 0 ||
    !('status' in record) ||
    (record.status !== 'pending' &&
      record.status !== 'attached' &&
      !(client === 'claude-code' && record.status === 'retained'))
  ) {
    throw new InstallApplyError('TARGET_UNOWNED', 'The plugin ownership record does not match.');
  }
  const ownedRecord: InstallRecord = {
    client,
    targetDirectory: record.targetDirectory,
    marketplaceName,
    version: record.version,
    status: record.status,
  };
  return { record: ownedRecord, target };
}

export async function hasCompletePlugin(
  targetDirectory: string,
  resources: ResolvedSelection['resources'],
  client: ClientId,
): Promise<boolean> {
  return hasPluginFiles(targetDirectory, installAdapter(client).files(resources));
}

export async function hasPluginFiles(
  targetDirectory: string,
  paths: readonly string[],
): Promise<boolean> {
  if (paths.length === 0) return false;
  for (const path of paths) {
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

export async function writeInstallRecord(directory: string, record: InstallRecord): Promise<void> {
  await writeFile(join(directory, INSTALL_RECORD_NAME), JSON.stringify(record, null, 2) + '\n');
}

export async function updateInstallRecord(
  target: string,
  record: InstallRecord,
  stage?: string,
): Promise<void> {
  const directory = stage ?? (await mkdtemp(join(dirname(target), '.praxis-record-')));
  try {
    await writeInstallRecord(directory, record);
    await rename(join(directory, INSTALL_RECORD_NAME), join(target, INSTALL_RECORD_NAME));
  } finally {
    if (!stage) {
      await rm(directory, { recursive: true, force: true });
    }
  }
}

export async function statIfPresent(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

export async function checkDirectoryPath(root: string, destination: string): Promise<string> {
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

export async function checkNewMarketplace(home: string, marketplace: string): Promise<string> {
  const existingParent = await checkDirectoryPath(home, pluginDirectory(marketplace));
  if (await statIfPresent(marketplace)) {
    throw new InstallApplyError('TARGET_UNOWNED', 'The marketplace appeared after preview.');
  }
  return existingParent;
}

export async function describeInstallFailure(
  step: InstallStep,
  client: ClientId,
  home: string,
  targetDirectory: string,
  previous: OwnedInstall | undefined,
  backup: string | undefined,
  cause: unknown,
  host?: InstallHostStatus,
): Promise<InstallationFailure> {
  let deployment: InstallRemaining['deployment'];
  try {
    const current = await findOwnedInstall(home, targetDirectory, client);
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
    host,
  );
}
