import { constants } from 'node:fs';
import type { Dirent } from 'node:fs';
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  rmdir,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';

export interface ConfigTarget {
  readonly root: string;
  readonly segments: readonly string[];
}

export function configPath(target: ConfigTarget): string {
  if (
    target.segments.some((part) => !part || part === '.' || part === '..' || /[\\/\0]/u.test(part))
  ) {
    throw new Error('Invalid configuration file path.');
  }
  return resolve(target.root, ...target.segments);
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

async function statIfPresent(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
}

async function configDirectory(target: ConfigTarget, create: boolean): Promise<string | null> {
  configPath(target);
  let directory = await realpath(target.root);
  for (const segment of target.segments) {
    directory = join(directory, segment);
    let stats = await statIfPresent(directory);
    if (!stats && create) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      stats = await lstat(directory);
    }
    if (!stats) return null;
    if (!stats.isDirectory()) throw new Error(`Unsafe configuration directory: ${directory}`);
  }
  return directory;
}

function fileParent(target: ConfigTarget): ConfigTarget {
  return { root: target.root, segments: target.segments.slice(0, -1) };
}

async function fileLocation(target: ConfigTarget, create: boolean): Promise<string | null> {
  configPath(target);
  const file = target.segments.at(-1);
  if (!file) throw new Error('Missing configuration file name.');
  const directory = await configDirectory(fileParent(target), create);
  return directory && join(directory, file);
}

export async function readConfigFile(target: ConfigTarget): Promise<string | null> {
  const path = await fileLocation(target, false);
  if (path === null) return null;
  const stats = await statIfPresent(path);
  if (!stats) return null;
  if (!stats.isFile()) throw new Error(`Unsafe configuration file: ${path}`);
  const bytes = await readFile(path, { flag: constants.O_RDONLY | constants.O_NOFOLLOW });
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

export async function listConfigDirectory(target: ConfigTarget): Promise<Dirent[]> {
  const directory = await configDirectory(target, false);
  return directory
    ? (await readdir(directory, { withFileTypes: true })).sort((a, b) =>
        a.name.localeCompare(b.name),
      )
    : [];
}

export async function replaceConfigFile(
  target: ConfigTarget,
  before: string | null,
  after: string | null,
): Promise<void> {
  const requireCurrent = async () => {
    if ((await readConfigFile(target)) !== before) {
      throw new Error(`Configuration changed after preview: ${configPath(target)}`);
    }
  };
  await requireCurrent();
  if (after === null) {
    const path = await fileLocation(target, false);
    if (before !== null && path !== null) await unlink(path);
    return;
  }
  const path = await fileLocation(target, true);
  if (!path) throw new Error(`Configuration directory unavailable: ${configPath(target)}`);
  const mode = (await statIfPresent(path))?.mode;
  const staging = await mkdtemp(join(dirname(path), '.praxis-models-'));
  try {
    const temporary = join(staging, 'config');
    await writeFile(temporary, after, { mode: mode === undefined ? 0o600 : mode & 0o777 });
    await requireCurrent();
    if ((await fileLocation(target, false)) !== path) {
      throw new Error(`Configuration path changed after preview: ${configPath(target)}`);
    }
    await rename(temporary, path);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

export async function withConfigLock<T>(target: ConfigTarget, apply: () => Promise<T>): Promise<T> {
  const directory = await configDirectory(fileParent(target), true);
  if (!directory) throw new Error('Configuration directory unavailable.');
  const lock = join(directory, '.role-models.lock');
  try {
    await mkdir(lock, { mode: 0o700 });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      throw new Error(`Role model configuration is locked: ${lock}`, { cause: error });
    }
    throw error;
  }
  try {
    return await apply();
  } finally {
    await rmdir(lock);
  }
}

export function absoluteTarget(homeDirectory: string, path: string, label: string): ConfigTarget {
  if (!isAbsolute(path) || path.split(sep).some((part) => part === '.' || part === '..'))
    throw new Error(`${label} must be an absolute path without dot components.`);
  const absolute = resolve(path);
  const fromHome = relative(homeDirectory, absolute);
  if (isAbsolute(fromHome)) {
    const { root } = parse(absolute);
    return { root, segments: absolute.slice(root.length).split(sep).filter(Boolean) };
  }
  // Preserve a trusted home ancestor's platform alias (/var on macOS), but
  // check every component beyond it through the shared no-symlink file layer.
  let root = resolve(homeDirectory);
  const segments = fromHome.split(sep).filter(Boolean);
  while (segments[0] === '..') {
    root = dirname(root);
    segments.shift();
  }
  return { root, segments };
}

export function childTarget(directory: ConfigTarget, name: string): ConfigTarget {
  return { ...directory, segments: [...directory.segments, name] };
}

export function withRolePath<T>(file: ConfigTarget, read: () => T): T {
  try {
    return read();
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`${configPath(file)}: ${reason}`, { cause });
  }
}
