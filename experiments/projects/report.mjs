import assert from 'node:assert/strict';
import fs from 'node:fs';
import { basename, join } from 'node:path';
import { batchJSON, readSeal } from '../evaluators/source/batch.mjs';
import { compare } from '../evaluators/source/comparison.mjs';
import { generationSources, scoreGeneration } from '../evaluators/source/generation-score.mjs';
import { indexProject, parserVersions } from '../evaluators/source/project.mjs';
import { scoreReview } from '../evaluators/source/review-score.mjs';
import { fingerprint, inside, scan, sha256 } from '../evaluators/source/snapshot.mjs';
import { usageSummary } from '../evaluators/source/usage.mjs';
import { loadCalibration, readCalibration, scoringCriteria } from './calibration.mjs';
import { coveredRules, dimension } from './capabilities.mjs';
import { seal, taskDirectory } from './checkpoint.mjs';
import { generationTargets } from './generation.mjs';
import { comparison, frozenMaterials } from './inputs.mjs';
import { compareReadings, processEvidence } from './readings.mjs';
import { evidenceVersion, reviewPositions, reviewRoots } from './review-evidence.mjs';
import { versionGroups } from './schedule.mjs';
import { verifyPosition } from './session.mjs';
import { verifyVerification } from './verification.mjs';

export { checkMeasurement } from './readings.mjs';

// 原件先全部核实，结果目录一次发布。重启时即使尚未写入调度快照也不会覆盖原判。
export async function scorePosition(dir, plan, position) {
  const slot = plan.slots[position];
  const { project, direction, group } = slot;
  const { settings } = plan;
  const subject = inside(dir, basename(taskDirectory(dir, { position, role: direction })));
  const { binding, record } = verifyPosition(subject);
  assert.deepEqual(binding.slot, slot, '受测位置不符');
  assert.deepEqual(binding.settings, settings, '受测环境不符');
  assert.deepEqual(binding.product, group === 'disabled' ? null : plan.products[group], '产品不符');
  assert.equal(settings.evidenceVersion, evidenceVersion, '取证版本不符');
  const input = frozenMaterials(project);
  assert.equal(binding.identity, fingerprint(input.frozen), '输入版本不符');
  const calibration = plan.handoff ? readCalibration(plan.handoff) : null;
  assert.equal(settings.criteria, scoringCriteria(calibration), '校准或判据发生变化');
  const { groups, sessions } = loadCalibration(calibration);
  const snapshot = scan(inside(subject, 'source'));
  const checks = [];
  const usage = [record];
  const originals = [receipt(subject)];
  const sessionsSeen = new Set([...sessions, record.session]);
  for (let ordinal = 0; ordinal < plan.budget.verification; ordinal++) {
    const out = inside(
      dir,
      basename(taskDirectory(dir, { position, role: 'verification', ordinal })),
    );
    const check = verifyVerification(out, subject, plan, position, ordinal);
    assert(!sessionsSeen.has(check.record.session), '复核会话与受测、校准或其他复核重复');
    sessionsSeen.add(check.record.session);
    checks.push(check);
    usage.push(check.record);
    originals.push(receipt(out));
  }
  assert(checks.length, '缺少独立复核');
  const { client, model, effort, permissions, timeout, tools, reviewer, criteria, analyzer } =
    settings;
  const conditions = {
    client,
    model,
    effort,
    permissions,
    timeout,
    tools,
    reviewer,
    criteria,
    analyzer,
    evidenceVersion,
    requirements: input.frozen.requirements,
    start: input.frozen.seed,
    prompt: binding.prompt,
    input: binding.input,
    tree: binding.tree,
  };
  const scored =
    direction === 'review'
      ? review(project, input, checks, snapshot)
      : generation(project, checks, snapshot, criteria, groups);
  const result = {
    registration: fingerprint(plan),
    position,
    ...slot,
    target: snapshot.digest,
    originals,
    usage,
    conditions: { ...conditions, ...scored.conditions },
    ...scored.sample,
    process: {
      ...processEvidence(subject, record.session),
      verificationPackets: checks.map((check) => check.binding.verification.packetDigest),
    },
  };
  const folder = 'score-' + position;
  const path = join(dir, folder);
  const digest = sha256(batchJSON(result));
  if (fs.existsSync(path)) {
    sealedScore(dir, position, digest);
  } else {
    const pending = fs.mkdtempSync(join(dir, '.score-'));
    seal(pending, 'results', result);
    fs.renameSync(pending, path);
  }
  return { digest };
}

function receipt(out) {
  return {
    directory: basename(out),
    seal: fs.readFileSync(inside(out, 'seal.sha256'), 'utf8').trim(),
  };
}

function rulesFor(expected) {
  return Object.fromEntries(expected.map(({ rule }) => [rule, dimension(rule)]));
}

function generation(project, checks, snapshot, criteria, groups) {
  const index = indexProject(snapshot.files);
  const expected = generationTargets(project);
  const target = snapshot.digest;
  const digest = fingerprint({ target, criteria, expected });
  const opinions = checks.map(({ record, answer }) => ({
    source: '独立只读',
    session: record.session,
    judgments: answer.judgments,
    digest,
  }));
  const stack = { 'commerce-web': 'next', 'business-api': 'python', 'workspace-cli': 'rust' }[
    project
  ];
  const available = !stack || index.stacks?.[stack]?.available;
  const sample = scoreGeneration(
    {
      target,
      criteria,
      expected,
      rules: rulesFor(expected),
      opinions,
      authorizedSessions: opinions.map(({ session }) => session),
      eligible: available ? coveredRules(groups) : new Set(),
    },
    generationSources(snapshot, index.files, true),
  );
  return {
    conditions: { stacks: parserVersions(index) },
    sample: {
      ...sample,
      gaps: index.gaps,
      extras: checks.flatMap(({ answer }) => answer.extras ?? []),
    },
  };
}

function review(project, input, checks, snapshot) {
  const roots = reviewRoots(project, input);
  const { tasks, answer } = checks[0].packet;
  const target = snapshot.digest;
  const digest = fingerprint({ target, comparison, roots, answer });
  const ids = new Map(tasks.map(({ id }, i) => [id, roots[i].root]));
  function root(id) {
    assert(ids.has(id), '独立复核未指向登记责任');
    return ids.get(id);
  }
  const votes = checks.map((check) => ({
    source: '独立只读',
    session: check.record.session,
    digest,
    judgments: check.answer.judgments.map((row) => ({
      ...row,
      ...(row.root !== undefined && row.verdict !== 'extra' && { root: root(row.root) }),
      ...(row.control !== undefined && { control: root(row.control) }),
    })),
  }));
  const { rows, extras, disputes } = scoreReview(
    {
      target,
      comparison,
      roots,
      answer,
      checks: votes,
    },
    snapshot,
  );
  return {
    conditions: { target, comparison, roots: fingerprint(roots) },
    sample: {
      rows,
      extras,
      expected: reviewPositions(roots),
      rules: rulesFor(roots),
      issues: disputes.map((item) => item.reason),
    },
  };
}

function sealedScore(dir, position, digest) {
  const folder = inside(dir, 'score-' + position);
  const score = readSeal(folder, 'results');
  assert.equal(
    fs.readFileSync(inside(folder, 'results.sha256'), 'utf8').trim(),
    digest,
    '评分结果或依据已变化',
  );
  return score;
}

function readScore(dir, plan, position, state, registration) {
  const score = sealedScore(dir, position, state.scores[position].digest);
  assert.equal(score.registration, registration, '评分来自其他登记');
  assert.equal(score.position, position, '评分位置不符');
  const slot = plan.slots[position];
  for (const key of Object.keys(slot)) assert.deepEqual(score[key], slot[key], '评分组别不符');
  const entries = state.ledger.entries.filter((row) => row.position === position);
  assert.equal(entries.length, 1 + plan.budget.verification, '缺少已结会话');
  assert.equal(score.originals.length, entries.length, '缺少原件');
  assert.equal(score.usage.length, entries.length, '缺少用量');
  for (const [i, original] of score.originals.entries()) {
    const role = i ? 'verification' : slot.direction;
    const ordinal = i ? i - 1 : 0;
    const name = basename(taskDirectory(dir, { position, role, ordinal }));
    assert.equal(original.directory, name, '原件归属错误');
    const out = inside(dir, name);
    const { record } = verifyPosition(out);
    assert.deepEqual(receipt(out), original, '会话与评分封存不符');
    assert.deepEqual(record, score.usage[i], '评分用量与原件不符');
    const row = entries.find((entry) => entry.role === role && (entry.ordinal ?? 0) === ordinal);
    assert.equal(row?.status, 'complete', '会话未结');
    for (const field of Object.keys(record))
      assert.deepEqual(row[field], record[field], '账本与原件不符');
  }
  return score;
}

function compareVersions(samples, versions, repetitions) {
  const comparisons = [];
  for (const [i, before] of versions.entries()) {
    for (const after of versions.slice(i + 1)) {
      const baseline = samples.filter((s) => s.group === before);
      const candidate = samples.filter((s) => s.group === after);
      let result;
      try {
        result = compare({ baseline, candidate, repetitions });
      } catch (error) {
        comparisons.push({
          before,
          after,
          pairs: [],
          blockers: [before + ' 与 ' + after + ' 不可比，' + error.message],
        });
        continue;
      }
      const pairs = result.pairs.map(({ changes, ...pair }) => ({
        ...pair,
        changes: changes.map(({ rule, responsibility, status, reason }) => ({
          rule,
          responsibility,
          status,
          reason,
        })),
      }));
      comparisons.push({
        before,
        after,
        pairs,
        blockers: result.blockers,
        baseline: result.baseline.totals,
        candidate: result.candidate.totals,
      });
    }
  }
  return comparisons;
}

// 仅核验已发布的结果。旧格式允许核对可读的原件和用量，不替它补发会话或补作新判。
export async function batchReport(dir, plan, state) {
  const registration = fingerprint(plan);
  const { entries, humanSeconds } = state.ledger;
  assert.equal(state.ledger.registration, registration, '账本与登记不符');
  const legacy = state.phase === 'legacy';
  const usage = usageSummary([{ usage: entries }]);
  const blockers = [...usage.gaps];
  const samples = new Map();
  const verified = [];
  for (const [position, slot] of plan.slots.entries()) {
    try {
      if (legacy) {
        const subject = entries.find((e) => e.position === position && e.role === slot.direction);
        if (subject?.status !== 'complete') continue;
        const out = inside(dir, basename(taskDirectory(dir, subject)));
        const { record, binding } = verifyPosition(out);
        assert.deepEqual(binding.slot, slot, '旧位置与登记不符');
        assert.deepEqual(binding.settings, plan.settings, '旧位置执行条件与登记不符');
        assert.deepEqual(
          binding.product,
          slot.group === 'disabled' ? null : plan.products[slot.group],
          '旧位置产品与登记不符',
        );
        for (const key of Object.keys(record))
          assert.deepEqual(record[key], subject[key], '旧账与原件不符');
        verified.push({ position, ...receipt(out) });
      } else if (Object.hasOwn(state.scores, position)) {
        samples.set(position, readScore(dir, plan, position, state, registration));
      }
    } catch (error) {
      blockers.push('位置 ' + position + ' 核验失败，' + error.message);
    }
  }
  const versions = versionGroups(plan.purpose);
  const groups = Map.groupBy(plan.slots.keys(), (position) => {
    const { project, direction, repeat } = plan.slots[position];
    return [project, direction, repeat].join('/');
  });
  const included = [];
  const contrasts = [];
  for (const [group, positions] of groups) {
    if (!positions.every((position) => samples.has(position))) {
      blockers.push(group + ' 缺少完整版本组或独立复核，未纳入比较');
      continue;
    }
    const sides = versions.map((name) =>
      positions.map((i) => samples.get(i)).find((s) => s.group === name),
    );
    assert(sides.every(Boolean), '版本组与登记不符');
    included.push(...sides);
    const contrast = {
      group,
      positions: sides.map((s) => s.position),
      uncachedInput: Object.fromEntries(sides.map((s) => [s.group, s.usage[0].uncachedInput])),
    };
    if (sides.length === 2) {
      contrast.uncachedInputSaved =
        sides[0].usage[0].uncachedInput - sides[1].usage[0].uncachedInput;
    }
    if (plan.measurement) {
      try {
        contrast.guidance = compareReadings(dir, plan, sides);
        if (!contrast.guidance.shared.length) blockers.push(group + ' 无可逐字对齐的共同正文');
      } catch (error) {
        blockers.push(group + ' 正文计量未决，' + error.message);
      }
    }
    contrasts.push(contrast);
  }
  const comparisons = included.length
    ? compareVersions(included, versions, Math.max(...plan.slots.map((s) => s.repeat)))
    : [];
  for (const item of comparisons) blockers.push(...item.blockers);
  const complete = entries.filter((entry) => entry.status === 'complete');
  const interrupted = entries.filter((entry) => entry.status !== 'complete');
  const completed =
    state.phase === 'complete' &&
    included.length === plan.slots.length &&
    !interrupted.length &&
    !usage.gaps.length;
  const elapsed = Date.parse(state.endedAt ?? state.updatedAt) - Date.parse(state.startedAt);
  return {
    registration,
    phase: state.phase,
    reason: state.reason,
    progress: {
      subjects: {
        completed: complete.filter((row) => ['generation', 'review'].includes(row.role)).length,
        planned: plan.slots.length,
      },
      verification: {
        completed: complete.filter((row) => row.role === 'verification').length,
        planned: plan.slots.length * plan.budget.verification,
      },
      groups: { completed: contrasts.length, planned: groups.size },
    },
    elapsedSeconds: elapsed >= 0 ? elapsed / 1000 : null,
    sessionSeconds: usage.fresh.seconds,
    humanSeconds,
    usage,
    lowerBound: interrupted.length > 0 || usage.gaps.length > 0,
    interrupted,
    verified,
    contrasts,
    comparisons,
    blockers,
    positions: [...samples.values()].map((s) => ({
      position: s.position,
      group: s.group,
      process: s.process,
      originals: s.originals,
      review: s.usage.slice(1).map((r) => r.session),
      author: s.usage[0].session,
      score: state.scores[s.position].digest,
      extras: s.extras,
      gaps: s.gaps,
    })),
    outcome: {
      completed,
      qualityMet: completed ? !comparisons.some((item) => item.blockers.length) : null,
      goalMet: completed && blockers.length ? false : null,
      adopted: false,
    },
  };
}
