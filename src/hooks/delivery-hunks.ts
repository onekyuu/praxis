import { createHash } from 'node:crypto';
import type { FileRecord, Fragment, Hunk, Snapshot } from './delivery.js';

export interface FragmentBase extends Hunk {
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

export const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export const content = (record: FileRecord | null | undefined) =>
  record === null || record === undefined ? '' : record.content;
export const same = (left: FileRecord | null | undefined, right: FileRecord | null | undefined) =>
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
export function fileDifferences(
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
export function anchor(value: string, hunk: Hunk) {
  const all = lines(value),
    start = hunk.oldStart - 1;
  return JSON.stringify([
    all.slice(Math.max(0, start - 2), start),
    all.slice(start + lines(hunk.before).length, start + lines(hunk.before).length + 2),
  ]);
}
export function versions<T extends FragmentBase>(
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
