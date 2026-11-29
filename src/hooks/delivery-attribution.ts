import { captureBaseline, inScope } from './delivery-snapshot.js';
import { anchor, content, fileDifferences, hash, same, versions } from './delivery-hunks.js';
import type { FragmentBase } from './delivery-hunks.js';
import type {
  FileRecord,
  FileRecords,
  Fragment,
  Hunk,
  ReconcileOptions,
  Reconciliation,
  Snapshot,
  WriteToken,
} from './delivery.js';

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
