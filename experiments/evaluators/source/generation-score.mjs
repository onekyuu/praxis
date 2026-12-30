import assert from 'node:assert/strict';
import { exceptionPremise } from '../../projects/generation.mjs';
import { evidenceVersion as currentEvidence } from '../../projects/review-evidence.mjs';
import { judgmentStatus } from './judgment.mjs';
import { positionKey, positions } from './metrics.mjs';
import { fingerprint, validSites } from './snapshot.mjs';

const text = (value) => typeof value === 'string' && value.trim().length > 0;

export function generationSources(snapshot, index, includeContext) {
  const files = new Map();
  const context = new Set();
  for (const { file, status } of index) {
    if (status !== 'parsed' && !(includeContext && status === 'context')) continue;
    files.set(file, snapshot.files.get(file));
    // JSON 锁文件能解析，仍不能充当定义或消费者。
    if (includeContext && (status === 'context' || /(^|\/)package-lock\.json$/.test(file)))
      context.add(file);
  }
  return { digest: snapshot.digest, files, context };
}

function sourceSites(sites, { files, context }) {
  if (!validSites(sites, files)) return [];
  return sites.filter((site) => !context?.has(site.split(':')[0]));
}

export function scoreGeneration(
  {
    target,
    criteria,
    expected,
    rules,
    opinions = [],
    authorizedSessions = [],
    eligible,
    evidenceVersion,
  },
  snapshot,
) {
  assert(text(target) && target === snapshot.digest, '生成目标树不符');
  assert(text(criteria) && Array.isArray(expected) && expected.length, '缺少冻结判据或预期责任');
  assert(eligible instanceof Set, '缺少本版可判范围');
  assert(
    Array.isArray(authorizedSessions) && authorizedSessions.every(text) && Array.isArray(opinions),
    '评审登记无效',
  );
  const sessions = new Set(authorizedSessions);
  const scope = new Set(expected.map(positionKey));
  assert(
    sessions.size === authorizedSessions.length && scope.size === expected.length,
    '重复登记会话或责任',
  );
  const digest = fingerprint({ target, criteria, expected });
  const judgments = [];
  for (const opinion of opinions) {
    const { session, source } = opinion;
    assert(source === '独立只读' && sessions.has(session), '非独立、未授权或重复评审');
    sessions.delete(session);
    assert.equal(opinion.digest, digest, '生成评审材料摘要不符');
    assert(Array.isArray(opinion.judgments), '评审意见须为数组');
    const seen = new Set();
    for (const judgment of opinion.judgments) {
      const { rule, responsibility, conformance, basis } = judgment;
      const { locations, consumers, reason, impact, counterevidence } = judgment;
      const key = positionKey({ rule, responsibility });
      assert(scope.has(key) && !seen.has(key), '未登记或重复的生成责任');
      seen.add(key);
      const status = judgmentStatus(judgment);
      const condition = evidenceVersion === currentEvidence ? judgment.condition : undefined;
      if (condition !== undefined)
        assert(
          basis === 'EXCEPTION' && condition === exceptionPremise(rule, responsibility),
          '例外前提与责任不符',
        );
      const sites = sourceSites(locations, snapshot);
      const uses = sourceSites(consumers, snapshot);
      let gap;
      if (!eligible.has(rule)) gap = '责任未覆盖或分析器不可用';
      else if (conformance === 'PASS' && status === 'UNKNOWN') gap = '缺少适用的放行依据';
      else if (
        !sites.length ||
        !uses.length ||
        !text(reason) ||
        !text(impact) ||
        !text(counterevidence)
      )
        gap = '缺少定义、消费者、判断依据、影响或反证';
      judgments.push({
        rule,
        responsibility,
        session,
        conformance,
        basis,
        ...(condition && { condition }),
        impact,
        counterevidence,
        locations: sites,
        consumers: uses,
        status: gap ? 'UNKNOWN' : status,
        reason: gap ?? reason,
      });
    }
  }
  const rows = positions({ direction: 'generation', rules, rows: judgments, expected });
  for (const row of rows) {
    row.consumers = [...new Set((row.references ?? [row]).flatMap((item) => item.consumers ?? []))];
    if (row.status === 'UNKNOWN') {
      row.conformance = 'UNKNOWN';
      row.basis = 'NONE';
      row.locations ??= [];
    }
  }
  return { rows, expected, rules };
}
