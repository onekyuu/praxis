import { GUIDANCE_RESOURCES, SKILL_RESOURCES } from './catalog.js';
import type { ResolvedSelection, Result, Selection, ClientId, EntryId } from './contracts.js';
import { lstat } from 'node:fs/promises';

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

type HostAction =
  'add-source' | 'install-plugin' | 'refresh-plugin' | 'uninstall-plugin' | 'remove-source';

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

  const target = await lstat(paths.targetDirectory).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return undefined;
    }

    throw error;
  });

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
