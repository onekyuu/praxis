import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';

export interface SnapshotOptions {
  maxFiles?: number;
  maxFileBytes?: number;
  maxSnapshotBytes?: number;
  maxReadBytes?: number;
  paths?: string[];
  scope?: string[];
  dependencies?: Record<string, string[]>;
}
export interface SnapshotSettings extends SnapshotOptions {
  maxFiles: number;
  maxFileBytes: number;
  maxSnapshotBytes: number;
  maxReadBytes: number;
}
export interface FileRecord {
  hash?: string;
  size?: number;
  content?: string;
  unavailable?: string;
}
export type FileRecords = Record<string, FileRecord | null | undefined>;
export interface SnapshotLayers {
  worktree: FileRecords;
  [layer: string]: FileRecords | undefined;
}
export interface Hunk {
  before: string;
  after: string;
  oldStart: number;
  newStart: number;
}
export interface UnknownFragment extends Partial<Hunk> {
  path: string;
  reason: string;
  layer?: string;
}
export interface Snapshot {
  workspace: string;
  git: string | null;
  commonDir: string | null;
  head: string | null;
  options: SnapshotSettings;
  layers: SnapshotLayers;
  unknown: UnknownFragment[];
}
export interface WriteEdit {
  path: string;
  before: string;
  after: string;
  change?: string;
}
export interface WriteInput {
  actor?: string;
  callId?: string;
  actionId?: string;
  paths?: string[];
  edits?: WriteEdit[];
  options?: SnapshotOptions;
  executionObserved?: boolean;
  success?: boolean;
  findingIds?: string[];
  conflict?: boolean;
}
export interface WriteToken extends WriteInput {
  workspace: string;
  before: Snapshot;
  after?: Snapshot;
}
export interface WriteRecord extends WriteToken {
  after: Snapshot;
}
interface FragmentBase extends Hunk {
  id: string;
  path: string;
  version: string;
  layers: string[];
  actor?: string;
  callIds?: string[];
  actionId?: string;
  change?: 'added' | 'deleted' | 'modified' | 'renamed';
  oldPath?: string;
}
export interface Fragment extends FragmentBase {
  fileVersion: string;
  dependencies: Record<string, string>;
  coverageVersion: string;
}
interface AttributedFragment extends FragmentBase {
  actor: string;
  callIds: string[];
}
interface EvidencedEdit extends Hunk {
  beforeHash?: string;
  unique: boolean;
  afterHash: string;
  anchor: string;
  sourceWorkspace: string;
  path: string;
  actor: string;
  callId: string;
  actionId?: string;
  callIds?: string[];
}
export interface ReconcileOptions extends SnapshotOptions {
  worktrees?: { baseline?: Snapshot; writes?: WriteToken[] }[];
  previousFragments?: Pick<Fragment, 'id' | 'path'>[];
}
export interface Reconciliation {
  fragments: Fragment[];
  unknown: UnknownFragment[];
  reverted: string[];
  snapshot: Snapshot;
}
export interface ComparisonOptions extends SnapshotOptions {
  base?: string;
  target?: string;
  currentDelivery?: boolean;
}
export interface Comparison {
  workspace: string;
  base: string;
  target: string;
  currentDelivery: boolean;
  fragments: Fragment[];
  unknown: UnknownFragment[];
  snapshot: Snapshot;
  baseSnapshot: FileRecords;
}
export interface ComparisonReconciliation {
  fragments: Fragment[];
  unknown: UnknownFragment[];
  invalidated: string[];
  added: Fragment[];
  snapshot: Snapshot;
}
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
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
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
function inScope(name: string, scope?: string[]) {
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
const content = (record: FileRecord | null | undefined) =>
  record === null || record === undefined ? '' : record.content;
const same = (left: FileRecord | null | undefined, right: FileRecord | null | undefined) =>
  (!left && !right) || (left?.hash && left.hash === right?.hash);
function lines(value: string): string[] {
  return value.match(/[^\n]*\n|[^\n]+$/g) || [];
}
function differences(before: string, after: string): Hunk[] | null {
  if (before === after) return [];
  let a = lines(before),
    b = lines(after);
  let prefix = 0,
    suffix = 0;
  while (prefix < Math.min(a.length, b.length) && a[prefix] === b[prefix]) prefix++;
  while (
    suffix < Math.min(a.length, b.length) - prefix &&
    a[a.length - suffix - 1] === b[b.length - suffix - 1]
  )
    suffix++;
  a = a.slice(prefix, a.length - suffix);
  b = b.slice(prefix, b.length - suffix);
  // Bound the quadratic alignment table; large changes remain explicitly unknown.
  if ((a.length + 1) * (b.length + 1) > 2000000) return null;
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j]
          ? 1 + table[(i + 1) * width + j + 1]
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  const hunks: Hunk[] = [];
  let i = 0,
    j = 0,
    current: Hunk | undefined;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      current = undefined;
      i++;
      j++;
      continue;
    }
    if (!current) {
      current = { before: '', after: '', oldStart: prefix + i + 1, newStart: prefix + j + 1 };
      hunks.push(current);
    }
    if (j < b.length && (i === a.length || table[i * width + j + 1] > table[(i + 1) * width + j]))
      current.after += b[j++];
    else current.before += a[i++];
  }
  return hunks;
}
function fileDifferences(
  beforeRecord: FileRecord | null | undefined,
  afterRecord: FileRecord | null | undefined,
  before: string,
  after: string,
) {
  const hunks = differences(before, after);
  if (hunks?.length === 0 && Boolean(beforeRecord) !== Boolean(afterRecord))
    return [{ before: '', after: '', oldStart: 1, newStart: 1 }];
  return hunks;
}
function anchor(value: string, hunk: Hunk) {
  const all = lines(value),
    start = hunk.oldStart - 1;
  return JSON.stringify([
    all.slice(Math.max(0, start - 2), start),
    all.slice(start + lines(hunk.before).length, start + lines(hunk.before).length + 2),
  ]);
}
function evidencedEdits(write: WriteToken, workspace: string): EvidencedEdit[] {
  if (
    write.workspace !== workspace ||
    !write.actor ||
    !write.callId ||
    (!write.after && (!write.executionObserved || write.success === false))
  )
    return [];
  const verified: EvidencedEdit[] = [];
  for (const edit of write.edits || []) {
    const before = content(write.before?.layers?.worktree?.[edit.path]);
    if (
      typeof before !== 'string' ||
      typeof edit.before !== 'string' ||
      typeof edit.after !== 'string'
    )
      continue;
    if (
      edit.before &&
      (before.indexOf(edit.before) < 0 ||
        before.indexOf(edit.before) !== before.lastIndexOf(edit.before))
    )
      continue;
    if (!edit.before && before !== '') continue;
    const expected = edit.before ? before.replace(edit.before, () => edit.after) : edit.after;
    const expectedRecord = edit.change === 'deleted' ? null : { content: expected };
    for (const hunk of fileDifferences(
      write.before.layers.worktree[edit.path],
      expectedRecord,
      before,
      expected,
    ) || []) {
      if (write.after) {
        const observed = content(write.after.layers?.worktree?.[edit.path]);
        if (
          typeof observed !== 'string' ||
          !(
            fileDifferences(
              write.before.layers.worktree[edit.path],
              write.after.layers.worktree[edit.path],
              before,
              observed,
            ) || []
          ).some(
            (item) =>
              item.before === hunk.before &&
              item.after === hunk.after &&
              item.oldStart === hunk.oldStart,
          )
        )
          continue;
      }
      verified.push({
        ...hunk,
        beforeHash: write.before.layers.worktree[edit.path]?.hash,
        unique:
          Boolean(hunk.before) && before.indexOf(hunk.before) === before.lastIndexOf(hunk.before),
        afterHash: hash(expected),
        anchor: anchor(before, hunk),
        sourceWorkspace: workspace,
        path: edit.path,
        actor: write.actor,
        callId: write.callId,
        actionId: write.actionId,
      });
    }
  }
  return verified;
}
function versions<T extends FragmentBase>(
  fragment: T,
  snapshot: Snapshot,
  layer: string,
): T & Fragment {
  const dependencies = Object.fromEntries(
    (snapshot.options.dependencies?.[fragment.path] || [])
      .sort()
      .map((name) => [
        name,
        snapshot.layers[layer]?.[name]?.hash ||
          (snapshot.layers[layer]?.[name] ? 'unknown' : 'deleted'),
      ]),
  );
  return {
    ...fragment,
    fileVersion: fragment.version,
    dependencies,
    coverageVersion: hash(JSON.stringify([fragment.id, dependencies])),
  };
}
function recover(record: FileRecord | null | undefined, name: string, writes: WriteToken[]) {
  const value = content(record);
  if (value !== undefined) return value;
  for (const write of writes)
    for (const snapshot of [write.before, write.after]) {
      const candidate = snapshot?.layers?.worktree?.[name];
      if (
        record?.hash &&
        record.hash === candidate?.hash &&
        typeof candidate.content === 'string' &&
        hash(candidate.content) === record.hash
      )
        return candidate.content;
    }
}
export async function reconcile(
  workspace: string,
  baseline: Snapshot,
  writes: WriteToken[] = [],
  options: ReconcileOptions = {},
): Promise<Reconciliation> {
  const snapshot = await captureBaseline(workspace, { ...baseline.options, ...options });
  const fragments: AttributedFragment[] = [];
  const unknown = [...baseline.unknown, ...snapshot.unknown];
  if (baseline.workspace !== snapshot.workspace)
    return {
      fragments: [],
      unknown: [{ path: '*', reason: 'baseline-workspace-mismatch' }],
      reverted: [],
      snapshot,
    };
  const sources = [{ workspace: snapshot.workspace, writes }];
  for (const child of options.worktrees || []) {
    if (
      child.baseline?.commonDir &&
      child.baseline.commonDir === baseline.commonDir &&
      child.baseline.workspace !== snapshot.workspace
    )
      sources.push({ workspace: child.baseline.workspace, writes: child.writes || [] });
    else unknown.push({ path: '*', reason: 'unverified-worktree' });
  }
  const edits: EvidencedEdit[] = [],
    chains: EvidencedEdit[] = [];
  for (const source of sources)
    for (const write of source.writes.slice(0, 1000))
      for (const edit of evidencedEdits(write, source.workspace)) {
        const previousIndex = chains.findLastIndex(
          (previous) =>
            previous.path === edit.path &&
            previous.actor === edit.actor &&
            previous.sourceWorkspace === edit.sourceWorkspace &&
            previous.afterHash === edit.beforeHash &&
            previous.after === edit.before &&
            previous.newStart === edit.oldStart,
        );
        if (previousIndex >= 0) {
          const previous = chains[previousIndex];
          const composed = {
            ...edit,
            before: previous.before,
            beforeHash: previous.beforeHash,
            unique: previous.unique,
            anchor: previous.anchor,
            oldStart: previous.oldStart,
            callIds: [...new Set([...(previous.callIds || [previous.callId]), edit.callId])],
          };
          chains[previousIndex] = composed;
          edits.push(composed);
        } else chains.push(edit);
        edits.push(edit);
      }
  if (sources.some((source) => source.writes.length > 1000))
    unknown.push({ path: '*', reason: 'write-count-limit' });
  for (const [layer, current] of Object.entries(snapshot.layers)) {
    if (!current) continue;
    const initial: FileRecords = Object.assign(Object.create(null), baseline.layers[layer]);
    for (const name of Object.keys(current))
      if (!Object.hasOwn(initial, name) && Object.hasOwn(baseline.layers.worktree, name))
        initial[name] = baseline.layers.worktree[name];
    for (const name of new Set([...Object.keys(initial), ...Object.keys(current)])) {
      if (
        !inScope(name, snapshot.options.scope) ||
        (snapshot.options.paths && !snapshot.options.paths.includes(name))
      )
        continue;
      if (
        (!Object.hasOwn(current, name) && snapshot.unknown.some((item) => item.path === '*')) ||
        (!Object.hasOwn(initial, name) && baseline.unknown.some((item) => item.path === '*'))
      ) {
        unknown.push({ path: name, reason: 'incomplete-discovery' });
        continue;
      }
      if (same(initial[name], current[name])) continue;
      const before = recover(initial[name], name, writes),
        after = recover(current[name], name, writes);
      if (before === undefined || after === undefined) {
        unknown.push({ path: name, reason: 'missing-content' });
        continue;
      }
      const hunks = fileDifferences(initial[name], current[name], before, after);
      if (!hunks) {
        unknown.push({ path: name, reason: 'diff-limit' });
        continue;
      }
      for (const hunk of hunks) {
        const evidence = edits.findLast(
          (edit) =>
            edit.path === name &&
            edit.before === hunk.before &&
            edit.after === hunk.after &&
            (edit.beforeHash === initial[name]?.hash
              ? edit.oldStart === hunk.oldStart
              : edit.anchor === anchor(before, hunk) ||
                (edit.unique && before.indexOf(hunk.before) === before.lastIndexOf(hunk.before))),
        );
        if (!evidence) {
          unknown.push({ path: name, ...hunk, reason: 'unattributed' });
          continue;
        }
        fragments.push({
          ...hunk,
          id: hash(JSON.stringify([name, hunk.before, hunk.after, anchor(before, hunk)])),
          path: name,
          change: !initial[name] ? 'added' : !current[name] ? 'deleted' : 'modified',
          version: current[name]?.hash || 'deleted',
          layers: [layer],
          actor: evidence.actor,
          callIds: evidence.callIds || [evidence.callId],
          ...(evidence.actionId ? { actionId: evidence.actionId } : {}),
        });
      }
    }
  }
  for (const added of fragments.filter((fragment) => fragment.change === 'added')) {
    const candidates = fragments.filter(
      (fragment) =>
        fragment.change === 'deleted' &&
        fragment.before === added.after &&
        fragment.layers[0] === added.layers[0] &&
        fragment.callIds[0] === added.callIds[0],
    );
    if (candidates.length !== 1) continue;
    const removed = candidates[0];
    added.change = 'renamed';
    added.oldPath = removed.path;
    added.before = removed.before;
    added.id = hash(JSON.stringify([removed.path, added.path, added.before, added.after]));
    fragments.splice(fragments.indexOf(removed), 1);
  }
  const versionedFragments = fragments.map((fragment) =>
    versions(fragment, snapshot, fragment.layers[0]),
  );
  const merged: Fragment[] = [];
  for (const fragment of versionedFragments) {
    if (Object.values(fragment.dependencies).includes('unknown')) {
      unknown.push({ path: fragment.path, reason: 'dependency-unavailable' });
      continue;
    }
    const existing = merged.find(
      (item) =>
        item.id === fragment.id &&
        item.version === fragment.version &&
        item.coverageVersion === fragment.coverageVersion,
    );
    if (existing) existing.layers.push(...fragment.layers);
    else merged.push(fragment);
  }
  const reverted = [
    ...new Set(
      (options.previousFragments || [])
        .filter(
          (fragment) =>
            !unknown.some((item) => item.path === fragment.path || item.path === '*') &&
            Object.entries(snapshot.layers).every(([layer, files]) =>
              same(files?.[fragment.path], baseline.layers[layer]?.[fragment.path]),
            ),
        )
        .map((fragment) => fragment.id),
    ),
  ];
  return { fragments: merged, unknown, reverted, snapshot };
}

async function comparisonLayer(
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
function compareFiles(
  initial: FileRecords,
  current: FileRecords,
  layer: string,
  snapshot: Snapshot,
) {
  const fragments: FragmentBase[] = [];
  const unknown: UnknownFragment[] = [];
  for (const name of new Set([...Object.keys(initial), ...Object.keys(current)])) {
    if (same(initial[name], current[name])) continue;
    const before = content(initial[name]),
      after = content(current[name]);
    if (before === undefined || after === undefined) {
      unknown.push({ path: name, reason: 'missing-content' });
      continue;
    }
    const hunks = fileDifferences(initial[name], current[name], before, after);
    if (!hunks) {
      unknown.push({ path: name, reason: 'diff-limit' });
      continue;
    }
    for (const hunk of hunks)
      fragments.push({
        ...hunk,
        id: hash(JSON.stringify([name, hunk.before, hunk.after, anchor(before, hunk)])),
        path: name,
        version: current[name]?.hash || 'deleted',
        layers: [layer],
      });
  }
  return {
    fragments: fragments
      .filter(
        (fragment) =>
          inScope(fragment.path, snapshot.options.scope) &&
          (!snapshot.options.paths || snapshot.options.paths.includes(fragment.path)),
      )
      .map((fragment) => versions(fragment, snapshot, layer))
      .filter((fragment) => {
        if (!Object.values(fragment.dependencies).includes('unknown')) return true;
        unknown.push({ path: fragment.path, reason: 'dependency-unavailable' });
        return false;
      }),
    unknown: unknown.filter((item) => inScope(item.path, snapshot.options.scope)),
  };
}
export async function captureComparison(
  workspace: string,
  options: ComparisonOptions = {},
): Promise<Comparison> {
  const snapshot = await captureBaseline(workspace, options);
  const base = options.base || (snapshot.git ? 'HEAD' : 'empty');
  const target = options.target || 'worktree';
  const baseSnapshot = await comparisonLayer(workspace, snapshot, base);
  const targetSnapshot = await comparisonLayer(workspace, snapshot, target);
  const result = compareFiles(baseSnapshot, targetSnapshot, target, {
    ...snapshot,
    layers: { ...snapshot.layers, [target]: targetSnapshot },
  });
  return {
    workspace: snapshot.workspace,
    base,
    target,
    currentDelivery: Boolean(options.currentDelivery),
    ...result,
    unknown: [...result.unknown, ...snapshot.unknown],
    snapshot,
    baseSnapshot,
  };
}
export async function reconcileComparison(
  workspace: string,
  comparison: Comparison,
): Promise<ComparisonReconciliation> {
  if (comparison.currentDelivery) {
    const snapshot = await captureBaseline(workspace, comparison.snapshot.options);
    const target = await comparisonLayer(workspace, snapshot, comparison.target);
    const current = compareFiles(comparison.baseSnapshot, target, comparison.target, {
      ...snapshot,
      layers: { ...snapshot.layers, [comparison.target]: target },
    });
    const matches = (a: Fragment, b: Fragment) =>
      a.id === b.id && a.coverageVersion === b.coverageVersion && a.version === b.version;
    return {
      fragments: comparison.fragments,
      unknown: [...comparison.unknown, ...current.unknown, ...snapshot.unknown],
      invalidated: comparison.fragments
        .filter((fragment) => !current.fragments.some((item) => matches(fragment, item)))
        .map((fragment) => fragment.id),
      added: current.fragments.filter(
        (fragment) => !comparison.fragments.some((item) => matches(fragment, item)),
      ),
      snapshot,
    };
  }
  return {
    fragments: comparison.fragments,
    unknown: comparison.unknown,
    invalidated: [],
    added: [],
    snapshot: comparison.snapshot,
  };
}
