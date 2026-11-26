import { readFile, realpath } from 'node:fs/promises';
import { resolve, join, sep } from 'node:path';
import { marketplaceName } from '../distribution.js';
import type { ClientId } from '../contracts.js';

export async function inspectMarketplace(
  marketplaceDirectory: string,
  manifestPath: string,
  client: ClientId,
): Promise<'exclusive' | 'shared' | 'unverified'> {
  const json = await readFile(manifestPath, 'utf8');
  let manifest: unknown;
  try {
    manifest = JSON.parse(json);
  } catch {
    return 'unverified';
  }
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !('name' in manifest) ||
    manifest.name !== marketplaceName ||
    !('plugins' in manifest) ||
    !Array.isArray(manifest.plugins)
  ) {
    return 'unverified';
  }
  const plugins: readonly unknown[] = manifest.plugins;
  const target = join(marketplaceDirectory, 'plugins', 'praxis');
  let ownsEntry = false;
  for (const plugin of plugins) {
    if (
      typeof plugin !== 'object' ||
      plugin === null ||
      !('name' in plugin) ||
      typeof plugin.name !== 'string' ||
      !('source' in plugin)
    ) {
      return 'unverified';
    }
    const source = plugin.source;
    let localPath: string | undefined;
    if (client === 'claude-code' && typeof source === 'string') {
      localPath = source;
    } else if (
      typeof source === 'object' &&
      source !== null &&
      'source' in source &&
      typeof source.source === 'string'
    ) {
      if (source.source === 'local' && client === 'codex') {
        if (!('path' in source) || typeof source.path !== 'string') return 'unverified';
        localPath = source.path;
      } else if (
        client === 'claude-code' &&
        !['github', 'url', 'git-subdir', 'npm', 'pip'].includes(source.source)
      ) {
        return 'unverified';
      }
    } else {
      return 'unverified';
    }
    if (plugin.name === 'praxis') {
      if (ownsEntry || localPath !== './plugins/praxis') return 'unverified';
      ownsEntry = true;
    } else if (localPath !== undefined) {
      const otherTarget = resolve(marketplaceDirectory, localPath);
      const resolvedTarget = await realpath(otherTarget).catch((error: unknown) => {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
          return otherTarget;
        }
        throw error;
      });
      if (pathsOverlap(resolvedTarget, target) || pathsOverlap(otherTarget, target)) {
        return 'unverified';
      }
    }
  }
  if (!ownsEntry) {
    return 'unverified';
  }
  return plugins.length === 1 ? 'exclusive' : 'shared';
}

function pathsOverlap(path: string, other: string): boolean {
  return path === other || path.startsWith(other + sep) || other.startsWith(path + sep);
}
