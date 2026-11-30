import { captureBaseline, comparisonLayer, inScope } from './delivery-snapshot.js';
import { anchor, content, fileDifferences, hash, same, versions } from './delivery-hunks.js';
import type { FragmentBase } from './delivery-hunks.js';
import type {
  Comparison,
  ComparisonOptions,
  ComparisonReconciliation,
  FileRecords,
  Fragment,
  Snapshot,
  UnknownFragment,
} from './delivery.js';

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
