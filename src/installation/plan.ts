import { selectResources } from '../catalog.js';
import type {
  ClientId,
  EntryId,
  HostAction,
  ResolvedSelection,
  Result,
  Selection,
} from '../contracts.js';
import {
  checkCodexInstallCommands,
  CodexHostError,
  CodexPackageError,
  isCodexMarketplaceRegistered,
  isCodexPluginAttached,
  readCodexPackageVersion,
  validateCodexPackageResources,
} from '../hosts/codex.js';
import { InstallApplyError } from './errors.js';
import {
  checkLocalMarketplace,
  checkNewMarketplace,
  findOwnedInstall,
  hasCompletePlugin,
  resolveInstallPaths,
  statIfPresent,
  type ApplyInstallOptions,
  type InstallRecord,
} from './local-state.js';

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
  readonly targetIdentity?: { readonly dev: number; readonly ino: number };
  readonly maintenance?: InstallMaintenance;
  readonly dependencyDetail?: string;
}

function selectInstallResources(selection: Selection): Result<ResolvedSelection> {
  if (selection.client !== 'codex') {
    return {
      ok: false,
      error: { code: 'UNKNOWN_CLIENT', path: ['client'], message: '当前安装流程仅支持 Codex。' },
    };
  }
  return selectResources(selection);
}

export async function previewInstall(
  selection: Selection,
  paths: InstallPreviewPaths,
  inspect: (paths: InstallPreviewPaths) => Promise<PreviewState>,
  operation: 'install' | 'remove' = 'install',
): Promise<Result<InstallPreview>> {
  const resolved = selectInstallResources(selection);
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

export function buildInstallPreview(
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
      hostActions.push(...planInstallHostActions(hasTarget, source));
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

export function planInstallHostActions(
  hasTarget: boolean,
  source: PreviewState['source'],
): readonly HostAction[] {
  if (source === 'absent') {
    return ['add-source', 'install-plugin'];
  }
  return [hasTarget && source === 'owned' ? 'refresh-plugin' : 'install-plugin'];
}

export async function previewLocalInstall(
  selection: Selection,
  options: ApplyInstallOptions,
  projectedVersion?: string,
): Promise<Result<InstallPreview>> {
  const resolved = selectInstallResources(selection);
  if (!resolved.ok) {
    return resolved;
  }
  const { home, root, targetDirectory } = await resolveInstallPaths(options.homeDirectory);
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
    candidateVersion =
      projectedVersion ?? (await readCodexPackageVersion(options.packageDirectory));
    if (projectedVersion === undefined) {
      await validateCodexPackageResources(resolved.value.resources, options.packageDirectory);
    }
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
    const maintenance = existing
      ? await inspectInstallMaintenance(existing.record, {
          root,
          candidateVersion,
          resources: resolved.value.resources,
          registered,
          runCodex: options.runCodex,
        })
      : 'initial-install';
    const retainsFiles = maintenance === 'unchanged' || maintenance === 'retry-attachment';
    const preview: InstallPreview = {
      ...base,
      candidateVersion,
      installedVersion,
      targetIdentity: existing && { dev: existing.target.dev, ino: existing.target.ino },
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

export async function inspectInstallMaintenance(
  record: InstallRecord,
  options: {
    readonly root: string;
    readonly candidateVersion: string;
    readonly resources: ResolvedSelection['resources'];
    readonly registered: boolean;
    readonly runCodex: ApplyInstallOptions['runCodex'];
  },
): Promise<Exclude<InstallMaintenance, 'initial-install'>> {
  if (record.version !== options.candidateVersion) {
    return 'replace-version';
  }
  if (!(await hasCompletePlugin(record.targetDirectory, options.resources))) {
    return 'repair-files';
  }
  if (
    record.status === 'attached' &&
    options.registered &&
    (await isCodexPluginAttached(options.root, options.candidateVersion, options.runCodex))
  ) {
    return 'unchanged';
  }
  return 'retry-attachment';
}

export function blockedPreview(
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
