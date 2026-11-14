import { lstat, mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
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
  generateCodexPlugin,
  isCodexMarketplaceRegistered,
  resolveCodexMarketplaceDirectory,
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

interface InstallRecord {
  readonly client: ClientId;
  readonly version: string;
  readonly targetDirectory: string;
  readonly marketplaceName: string;
  readonly status: 'pending' | 'attached';
}

const INSTALL_RECORD_NAME = '.praxis-install.json';

export async function applyInstall(
  preview: InstallPreview,
  options: ApplyInstallOptions,
): Promise<void> {
  if (
    preview.deployment !== 'create' ||
    preview.conflicts.length > 0 ||
    preview.limitations.length > 0
  ) {
    throw new InstallApplyError(
      'INSTALL_BLOCKED',
      'The preview does not permit a new installation.',
    );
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

  await checkNewMarketplace(home, root);
  await checkNewSource(root, options.runCodex);
  const stagingParent = await checkNewMarketplace(home, root);
  const stagingDirectory = await mkdtemp(join(stagingParent, '.praxis-stage-'));
  try {
    const stagedMarketplace = join(stagingDirectory, 'marketplace');
    const version = await generateCodexPlugin(
      selected.value.resources,
      stagedMarketplace,
      options.packageDirectory,
    );
    const targetDirectory = resolveCodexPluginDirectory(root);
    const record: InstallRecord = {
      client: preview.client,
      version,
      targetDirectory,
      marketplaceName: CODEX_MARKETPLACE_NAME,
      status: 'pending',
    };
    await writeInstallRecord(resolveCodexPluginDirectory(stagedMarketplace), record);

    await checkNewMarketplace(home, root);
    await checkNewSource(root, options.runCodex);
    const existingParent = await checkNewMarketplace(home, root);
    await createInstallParents(existingParent, dirname(root));
    await checkNewMarketplace(home, root);
    await rename(stagedMarketplace, root);

    await applyCodexHostActions(root, ['add-source', 'install-plugin'], options.runCodex);
    await writeInstallRecord(stagingDirectory, { ...record, status: 'attached' });
    await rename(
      join(stagingDirectory, INSTALL_RECORD_NAME),
      join(targetDirectory, INSTALL_RECORD_NAME),
    );
  } finally {
    await rm(stagingDirectory, { recursive: true, force: true });
  }
}

async function checkNewSource(
  root: string,
  runCodex: ApplyInstallOptions['runCodex'],
): Promise<void> {
  if (await isCodexMarketplaceRegistered(root, runCodex)) {
    throw new InstallApplyError(
      'SOURCE_CONFLICT',
      'The marketplace registration changed after preview.',
    );
  }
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
  ) {
    super(message);
    this.name = 'InstallApplyError';
  }
}

async function writeInstallRecord(directory: string, record: InstallRecord): Promise<void> {
  await writeFile(join(directory, INSTALL_RECORD_NAME), JSON.stringify(record, null, 2) + '\n');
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

async function checkNewMarketplace(home: string, marketplace: string): Promise<string> {
  let parent = home;
  let existingParent = home;
  const target = resolveCodexPluginDirectory(marketplace);
  for (const segment of relative(home, target).split(sep)) {
    parent = join(parent, segment);
    const entry = await statIfPresent(parent);
    if (!entry) {
      break;
    }
    if (entry.isSymbolicLink() || !entry.isDirectory()) {
      throw new InstallApplyError('INVALID_TARGET', `Unsafe install path: ${parent}`);
    }
    existingParent = parent;
  }

  if (await statIfPresent(marketplace)) {
    throw new InstallApplyError('TARGET_UNOWNED', 'The marketplace appeared after preview.');
  }
  return existingParent;
}
