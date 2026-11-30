import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';

import { hash } from './delivery-hunks.js';
import type {
  FileRecord,
  FileRecords,
  Snapshot,
  SnapshotLayers,
  SnapshotOptions,
  SnapshotSettings,
  UnknownFragment,
  WriteInput,
  WriteRecord,
  WriteToken,
} from './delivery.js';

interface CachedRecord extends FileRecord {
  hash: string;
  size: number;
}
interface Budget extends SnapshotSettings {
  remaining: number;
  readRemaining: number;
  blobs: Map<string, CachedRecord>;
  unknown?: UnknownFragment[];
}

const run = promisify(execFile);
const defaults = {
  maxFiles: 10000,
  maxFileBytes: 1024 * 1024,
  maxSnapshotBytes: 8 * 1024 * 1024,
  maxReadBytes: 16 * 1024 * 1024,
};
function git(workspace: string, args: string[], encoding?: 'utf8'): Promise<string>;
function git(workspace: string, args: string[], encoding: null): Promise<Buffer>;
async function git(
  workspace: string,
  args: string[],
  encoding: 'utf8' | null = 'utf8',
): Promise<string | Buffer> {
  return (await run('git', ['-C', workspace, ...args], { encoding, maxBuffer: 8 * 1024 * 1024 }))
    .stdout;
}
function validPath(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name !== '' &&
    !path.isAbsolute(name) &&
    !name.split(/[\\/]/).includes('..') &&
    !name.split(/[\\/]/).includes('.git')
  );
}
export function inScope(name: string, scope?: string[]) {
  return (
    !scope ||
    scope.some(
      (prefix) =>
        prefix === '.' ||
        prefix === '' ||
        name === prefix ||
        name.startsWith(`${prefix.replace(/\/$/, '')}/`),
    )
  );
}
async function namesIn(workspace: string, options: SnapshotSettings) {
  if (options.paths) return [...new Set(options.paths)];
  try {
    return (await git(workspace, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']))
      .split('\0')
      .filter(Boolean);
  } catch {
    const names: string[] = [];
    async function walk(directory: string, prefix = ''): Promise<void> {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        if (['.git', '.omo', 'node_modules'].includes(entry.name)) continue;
        const name = prefix + entry.name;
        if (entry.isDirectory()) await walk(path.join(directory, entry.name), `${name}/`);
        else names.push(name);
        if (names.length > options.maxFiles) return;
      }
    }
    await walk(workspace);
    return names;
  }
}
function cacheBytes(bytes: Buffer, budget: Budget) {
  const record: CachedRecord = { hash: hash(bytes), size: bytes.length };
  const value = bytes.toString('utf8');
  if (bytes.includes(0)) record.unavailable = 'binary';
  else if (!Buffer.from(value).equals(bytes)) record.unavailable = 'invalid-utf8';
  else record.content = value;
  const header = Buffer.from(`blob ${bytes.length}\0`);
  for (const algorithm of ['sha1', 'sha256'])
    budget.blobs.set(createHash(algorithm).update(header).update(bytes).digest('hex'), record);
  return record;
}
function retain(record: CachedRecord, budget: Budget) {
  const { content, ...rest } = record;
  const retained: CachedRecord = rest;
  if (content !== undefined && budget.remaining >= record.size) {
    retained.content = content;
    budget.remaining -= record.size;
  }
  return retained;
}
async function fileAt(workspace: string, name: string, budget: Budget): Promise<FileRecord | null> {
  if (!validPath(name)) return { unavailable: 'invalid-path' };
  try {
    const absolute = path.join(workspace, name);
    const resolved = await realpath(absolute);
    if (!resolved.startsWith(`${workspace}${path.sep}`))
      return { unavailable: 'outside-workspace' };
    const stat = await lstat(absolute);
    if (!stat.isFile()) return { unavailable: 'not-regular-file' };
    if (stat.size > budget.maxFileBytes) return { unavailable: 'file-limit', size: stat.size };
    if (stat.size > budget.readRemaining) return { unavailable: 'read-limit', size: stat.size };
    const handle = await open(resolved, 'r');
    let bytes;
    try {
      const buffer = Buffer.alloc(stat.size + 1);
      let count = 0;
      while (count < buffer.length) {
        const read = await handle.read(buffer, count, buffer.length - count, count);
        if (read.bytesRead === 0) break;
        count += read.bytesRead;
      }
      if (count > stat.size) return { unavailable: 'changed-during-read' };
      bytes = buffer.subarray(0, count);
    } finally {
      await handle.close();
    }
    budget.readRemaining -= bytes.length;
    return retain(cacheBytes(bytes, budget), budget);
  } catch (error) {
    const code =
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      typeof error.code === 'string'
        ? error.code
        : undefined;
    if (code === 'ENOENT') return null;
    return { unavailable: code || 'read-failed' };
  }
}
async function gitLayer(
  workspace: string,
  target: string,
  budget: Budget,
  paths?: string[],
  scope?: string[],
): Promise<FileRecords> {
  const listing =
    target === 'index'
      ? await git(workspace, ['ls-files', '--stage', '-z'])
      : await git(workspace, ['ls-tree', '-r', '-z', target]);
  const records: FileRecords = Object.create(null);
  const dependencies = Object.values(budget.dependencies || {}).flat();
  const entries = listing
    .split('\0')
    .filter(Boolean)
    .map((entry) => {
      const separator = entry.indexOf('\t');
      return { metadata: entry.slice(0, separator), name: entry.slice(separator + 1) };
    })
    .filter(
      ({ name }) =>
        dependencies.includes(name) || ((!paths || paths.includes(name)) && inScope(name, scope)),
    );
  if (entries.length > budget.maxFiles)
    budget.unknown?.push({ path: '*', reason: 'file-count-limit', layer: target });
  for (const { metadata, name } of entries.slice(0, budget.maxFiles)) {
    const fields = metadata.split(' ');
    const oid = target === 'index' ? fields[1] : fields[2];
    if (fields[0] !== '100644' && fields[0] !== '100755') {
      records[name] = { unavailable: 'not-regular-file' };
      continue;
    }
    if (target === 'index' && fields[2] !== '0') {
      records[name] = { unavailable: 'unmerged-index' };
      continue;
    }
    let record = budget.blobs.get(oid);
    if (!record) {
      const size = Number((await git(workspace, ['cat-file', '-s', oid])).trim());
      if (size > budget.maxFileBytes) {
        records[name] = { unavailable: 'file-limit', size };
        continue;
      }
      if (size > budget.readRemaining) {
        records[name] = { unavailable: 'read-limit', size };
        continue;
      }
      const bytes = await git(workspace, ['cat-file', 'blob', oid], null);
      budget.readRemaining -= bytes.length;
      record = cacheBytes(bytes, budget);
    }
    records[name] = retain(record, budget);
  }
  return records;
}
export async function captureBaseline(
  workspace: string,
  options: SnapshotOptions = {},
): Promise<Snapshot> {
  const settings: SnapshotSettings = { ...defaults };
  for (const key of ['maxFiles', 'maxFileBytes', 'maxSnapshotBytes', 'maxReadBytes'] as const)
    if (options[key] !== undefined) settings[key] = options[key];
  if (options.paths !== undefined) settings.paths = options.paths;
  if (options.scope !== undefined) settings.scope = options.scope;
  if (options.dependencies !== undefined) settings.dependencies = options.dependencies;
  workspace = await realpath(workspace);
  const budget: Budget = {
    ...settings,
    remaining: settings.maxSnapshotBytes,
    readRemaining: settings.maxReadBytes,
    blobs: new Map(),
  };
  const names = [
    ...new Set([
      ...(await namesIn(workspace, settings)).filter((name) => inScope(name, settings.scope)),
      ...Object.values(settings.dependencies || {}).flat(),
    ]),
  ];
  const files: FileRecords = Object.create(null);
  const unknown: UnknownFragment[] = [];
  budget.unknown = unknown;
  for (const name of names.slice(0, settings.maxFiles))
    files[name] = await fileAt(workspace, name, budget);
  if (names.length > settings.maxFiles) unknown.push({ path: '*', reason: 'file-count-limit' });
  const layers: SnapshotLayers = { worktree: files };
  let repository: string | null = null,
    head: string | null = null,
    commonDir: string | null = null;
  try {
    repository = (await git(workspace, ['rev-parse', '--show-toplevel'])).trim();
  } catch {}
  if (repository) {
    commonDir = await realpath(
      path.resolve(workspace, (await git(workspace, ['rev-parse', '--git-common-dir'])).trim()),
    );
    try {
      head = (await git(workspace, ['rev-parse', '--verify', 'HEAD'])).trim();
    } catch {}
    layers.index = await gitLayer(workspace, 'index', budget, settings.paths, settings.scope);
    layers.head = head
      ? await gitLayer(workspace, head, budget, settings.paths, settings.scope)
      : {};
  }
  return { workspace, git: repository, commonDir, head, options: settings, layers, unknown };
}
export async function captureWrite(
  workspace: string,
  input: WriteInput,
  options: SnapshotOptions = {},
): Promise<WriteToken> {
  const before = await captureBaseline(workspace, {
    ...input.options,
    ...options,
    paths: input.paths || input.edits?.map((edit) => edit.path) || [],
  });
  return { ...input, workspace: before.workspace, before };
}
export async function observeWrite(
  workspace: string,
  token: WriteToken,
  outcome: { success?: boolean } = {},
): Promise<WriteRecord> {
  return {
    ...token,
    after: await captureBaseline(workspace, {
      ...token.before.options,
      paths: Object.keys(token.before.layers.worktree),
    }),
    success: outcome.success,
  };
}
export async function comparisonLayer(
  workspace: string,
  snapshot: Snapshot,
  ref: string,
): Promise<FileRecords> {
  if (ref === 'empty') return {};
  if (ref === 'worktree' || ref === 'index') return snapshot.layers[ref] || {};
  if (ref === 'HEAD') return snapshot.layers.head || {};
  const oid = (
    await git(workspace, ['rev-parse', '--verify', '--end-of-options', `${ref}^{tree}`])
  ).trim();
  return gitLayer(
    workspace,
    oid,
    {
      ...snapshot.options,
      remaining: snapshot.options.maxSnapshotBytes,
      readRemaining: snapshot.options.maxReadBytes,
      blobs: new Map(),
      unknown: snapshot.unknown,
    },
    snapshot.options.paths,
    snapshot.options.scope,
  );
}
