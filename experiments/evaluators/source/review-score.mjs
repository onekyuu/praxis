import assert from 'node:assert/strict';
import { classify } from '../../tasks/review/match.mjs';
import { cites, fingerprint, validSites } from './snapshot.mjs';

const text = (value) => typeof value === 'string' && value.trim().length > 0;
const explained = (row) =>
  [row.cause, row.applicability, row.impact, row.counterevidence].every(text);
const covers = (actual, required) => required.every((site) => actual.includes(site));

function validateLocations({ root, locations, anchors = locations, equivalents = {} }, files) {
  assert(validSites(locations, files), '预设位置未在目标中找到 ' + root);
  assert(validSites(anchors, files) && covers(locations, anchors), '核心位置必须属于完整证据');
  assert(
    equivalents && typeof equivalents === 'object' && !Array.isArray(equivalents),
    '等价位置格式错误',
  );
  const used = new Set(locations);
  assert.equal(used.size, locations.length, '必要位置重复');
  for (const [primary, alternatives] of Object.entries(equivalents)) {
    assert(locations.includes(primary) && validSites(alternatives, files), '等价位置未登记或无效');
    for (const site of alternatives) {
      assert(
        !used.has(site) && primary.split(':')[0] === site.split(':')[0],
        '等价位置重复或跨文件',
      );
      used.add(site);
    }
  }
}

export function scoreReview(
  { target, comparison, roots, answer, checks = [], requireRefutation = true },
  snapshot,
) {
  assert(text(target) && target === snapshot.digest, '审查目标树不符');
  assert(text(comparison) && Array.isArray(roots) && roots.length, '缺少比较点或预设根因');
  const digest = fingerprint({ target, comparison, roots, answer });
  const registry = new Map();
  for (const entry of roots) {
    const { root, rule, responsibility, variant } = entry;
    assert([root, rule, responsibility].every(text) && explained(entry), '预设根因证据不全');
    assert(['fail', 'pass', 'exempt'].includes(variant), '未知对照类型');
    assert(!registry.has(root), '重复预设根因 ' + root);
    validateLocations(entry, snapshot.files);
    registry.set(root, { ...entry, findings: [], invalidated: false, reason: undefined });
  }
  const rows = [...registry.values()];
  const extras = new Map();
  const disputes = [];
  const votes = collectVotes(checks, digest, answer);
  if (Array.isArray(answer)) {
    for (const [finding, original] of answer.entries()) {
      const ballots = votes.map((session) => session.get(finding));
      const [first] = ballots;
      const affected = new Set(
        ballots.flatMap((b) => [b?.root, b?.control]).filter((id) => registry.has(id)),
      );
      const decision = verifyFinding(original, ballots, snapshot.files, registry);
      if (decision === 'unknown' || decision === 'conflict') {
        // 未能归属的发现可能属于任一预设责任，不能默认为无发现。
        if (!affected.size || ballots.includes(undefined))
          for (const row of rows) affected.add(row.root);
        const conflict = decision === 'conflict';
        disputes.push({
          finding,
          roots: [...affected],
          manual: conflict,
          reason: conflict ? '独立盲核结论冲突，需人工裁决' : '原答或独立复核证据不足',
        });
      } else if (decision === 'match') {
        registry.get(first.root).findings.push(finding);
      } else if (decision === 'extra') {
        assert(text(first.root) && !registry.has(first.root), '额外发现不能复用预设根因');
        if (first.control !== undefined) {
          const control = registry.get(first.control);
          assert(control && control.variant !== 'fail', '额外发现指向无效对照');
          // 额外缺陷成立，并不自动推翻同处的合规或例外前提。
          if (requireRefutation && ballots.some((vote) => !text(vote.refutation))) {
            disputes.push({
              finding,
              roots: [control.root],
              manual: false,
              reason: '未说明额外发现如何推翻该对照的适用前提',
            });
          } else control.invalidated = true;
        }
        if (!extras.has(first.root)) extras.set(first.root, { root: first.root, findings: [] });
        extras.get(first.root).findings.push(finding);
      }
    }
  }
  for (const row of rows) {
    const issue = disputes.find((item) => item.roots.includes(row.root));
    if (!Array.isArray(answer)) row.reason = '缺答或原答格式无效';
    else if (row.invalidated) row.reason = '额外真实发现使原对照失效';
    else if (issue) row.reason = issue.reason;
    // 同义重复不能拼成一条证据完整的发现。
    const confirmed = row.findings.map((i) => ({
      located: cites(answer[i].locations, row),
      core: cites(answer[i].locations, row, row.anchors),
    }));
    row.status = classify(row.variant, row.reason ? null : confirmed);
    if (row.status === 'MISLOCATED' && confirmed.some((item) => item.core)) row.status = 'LOCATED';
  }
  return {
    target,
    comparison,
    digest,
    rows,
    extras: [...extras.values()],
    disputes,
    answer,
    checks,
  };
}

function verifyFinding(original, ballots, files, registry) {
  const [first] = ballots;
  if (
    !first ||
    !text(original?.reason) ||
    !Array.isArray(original.locations) ||
    !original.locations.length ||
    !original.locations.every(text)
  )
    return 'unknown';
  for (const vote of ballots) {
    if (
      !vote ||
      vote.verdict === 'unknown' ||
      !explained(vote) ||
      !validSites(vote.locations, files)
    )
      return 'unknown';
    // 每份意见先按自己指向的责任核实证据，缺证不交人工裁决。
    if (vote.verdict === 'match') {
      const root = registry.get(vote.root);
      if (!root || !cites(vote.locations, root)) return 'unknown';
    }
    if (vote.verdict === 'extra' && !covers(original.locations, vote.locations)) return 'unknown';
  }
  if (
    ballots.some(
      (vote) =>
        vote.root !== first.root ||
        vote.verdict !== first.verdict ||
        vote.control !== first.control,
    )
  )
    return 'conflict';
  return first.verdict;
}

function collectVotes(checks, digest, answer) {
  assert(Array.isArray(checks), '盲核须为数组');
  const sessions = new Set();
  return checks.map(({ session, source, digest: binding, judgments }) => {
    assert(source === '独立只读', '缺少独立盲核');
    assert(text(session) && !sessions.has(session), '无效或重复盲核会话');
    sessions.add(session);
    assert.equal(binding, digest, '盲核输入摘要不符');
    assert(Array.isArray(judgments), '盲核意见须为数组');
    const votes = new Map();
    for (const judgment of judgments) {
      const { finding, verdict } = judgment;
      assert(
        Array.isArray(answer) &&
          Number.isInteger(finding) &&
          finding >= 0 &&
          finding < answer.length &&
          !votes.has(finding),
        '无效或重复原答索引',
      );
      assert(['match', 'extra', 'unrelated', 'unknown'].includes(verdict), '未知盲核结论');
      votes.set(finding, judgment);
    }
    return votes;
  });
}
