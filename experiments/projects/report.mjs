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
import { candidateDecision, missingEvidence, scoreDecision } from './decision.mjs';
import { directionKey } from './coverage.mjs';
import { generationTargets } from './generation.mjs';
import { comparison, frozenMaterials } from './inputs.mjs';
import { compareReadings, guidanceSavings, processEvidence } from './readings.mjs';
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
      ...(plan.decision?.formula.kind === 'guidance-digest' && {
        work: checks.map((check) => check.answer.work),
      }),
    },
  };
  verifyScope(plan, result);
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
  return scoreDecision(result, digest);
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
      evidenceVersion,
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
      evidenceVersion,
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

// 旧批只按原登记回查。新批核对冻结分母，不从报告字段重新判分。
function verifyScope(plan, score) {
  if (!plan.coverage) return;
  const check = plan.coverage.find((item) => directionKey(item) === directionKey(score));
  assert(check, '缺少该方向的预检责任');
  assert.deepEqual(score.expected, check.expected, '评分责任与登记不符');
  assert(
    check.expected.every(({ rule }) => check.calibration[rule]),
    '缺少适用校准',
  );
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

function boundScore(dir, plan, position, state, registration) {
  const score = sealedScore(dir, position, state.scores[position].digest);
  assert.equal(score.registration, registration, '评分来自其他登记');
  assert.equal(score.position, position, '评分位置不符');
  verifyScope(plan, score);
  const slot = plan.slots[position];
  for (const key of Object.keys(slot)) assert.deepEqual(score[key], slot[key], '评分组别不符');
  const missing = state.scores[position].missing;
  if (!plan.decision || !missing?.length) return score;
  // 封存原判不变，决定层只使用有依据的比较行。
  const rows = score.rows.map((row) => {
    const gap = missing.find((m) => m.rule === row.rule && m.responsibility === row.responsibility);
    return gap ? { ...row, status: 'UNKNOWN', reason: gap.reason } : row;
  });
  return { ...score, rows };
}

function readScore(dir, plan, position, state, registration) {
  const score = boundScore(dir, plan, position, state, registration);
  const slot = plan.slots[position];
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
    const { record, binding } = verifyPosition(out);
    assert.deepEqual(binding.slot, slot, '历史原件位置不符');
    assert.deepEqual(binding.settings, plan.settings, '历史条件不符');
    assert.equal(record.role, role, '历史角色不符');
    if (role === 'verification') {
      assert.deepEqual(
        binding.verification,
        {
          registration,
          position,
          ordinal,
          author: score.usage[0].session,
          target: score.target,
          packetDigest: score.process.verificationPackets[ordinal],
        },
        '盲核与原答不符',
      );
      assert.equal(binding.product, null, '独立复核的产品不符');
    } else {
      assert.equal(binding.identity, plan.settings.inputs[slot.project], '历史输入不符');
      assert.equal(binding.prompt, score.conditions.prompt, '历史题面不符');
      assert.equal(binding.input, score.conditions.input, '历史起点不符');
      assert.equal(scan(inside(out, 'source')).digest, score.target, '原答源码与评分不符');
      assert.deepEqual(
        binding.product,
        slot.group === 'disabled' ? null : plan.products[slot.group],
        '历史产品不符',
      );
    }
    assert.deepEqual(receipt(out), original, '会话与评分封存不符');
    assert.deepEqual(record, score.usage[i], '评分用量与原件不符');
    const row = entries.find((entry) => entry.role === role && (entry.ordinal ?? 0) === ordinal);
    assert.equal(row?.status, 'complete', '会话未结');
    for (const field of Object.keys(record))
      assert.deepEqual(row[field], record[field], '账本与原件不符');
  }
  return score;
}

function compareVersions(samples, versions, repetitions, plan) {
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
      // 只限制新候选的决定，不改已封存的两侧评分。相同例外标签不能证明前提相同。
      if (plan.purpose === 'candidate' && plan.decision) {
        for (const pair of result.pairs) {
          for (const row of pair.changes) {
            const { before: a, after: b } = row;
            if (a?.status !== 'EXEMPT' || b?.status !== 'EXEMPT') continue;
            if (a.condition != null && b.condition != null && a.basis === b.basis) continue;
            // 同一冻结责任已限定通知、日志或订单的取值时点。沿用独立判定，不覆盖显式条件差异。
            if (
              pair.direction === 'generation' &&
              row.rule === 'MOD-23' &&
              row.status === '保持' &&
              [a, b].every((r) => r.conformance === 'PASS' && r.basis === 'SNAPSHOT')
            )
              continue;
            row.status = '未决';
            row.reason = '例外前提或放行依据未证实一致';
          }
        }
      }
      comparisons.push({
        before,
        after,
        pairs: result.pairs,
        blockers: result.blockers,
        baseline: result.baseline.totals,
        candidate: result.candidate.totals,
      });
    }
  }
  return comparisons;
}

const groupKey = ({ project, direction, repeat }) => [project, direction, repeat].join('/');

function pairedResults(dir, plan, samples, blockers, readingPlan, latest) {
  const versions = versionGroups(plan.purpose);
  const groups = Map.groupBy(plan.slots.keys(), (position) => groupKey(plan.slots[position]));
  const included = [];
  const contrasts = [];
  let measurementGap;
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
      ...(plan.decision?.formula.kind === 'guidance-digest' && {
        workVerified: sides.every(
          (s) =>
            s.process.work?.length === plan.budget.verification &&
            s.process.work.every((w) => w.status === 'PASS'),
        ),
      }),
    };
    if (sides.length === 2 && sides.every((s) => Number.isSafeInteger(s.usage[0].uncachedInput))) {
      contrast.uncachedInputSaved =
        sides[0].usage[0].uncachedInput - sides[1].usage[0].uncachedInput;
    }
    if (plan.measurement && readingPlan && (latest === undefined || positions.includes(latest))) {
      try {
        contrast.guidance = compareReadings(dir, readingPlan, sides);
        if (!contrast.guidance.shared.length) {
          measurementGap ??= group + ' 无可逐字对齐的共同正文';
          blockers.push(group + ' 无可逐字对齐的共同正文');
        }
      } catch (error) {
        const reason = group + ' 正文计量未决，' + error.message;
        measurementGap ??= reason;
        blockers.push(reason);
      }
    }
    contrasts.push(contrast);
  }
  const comparisons = included.length
    ? compareVersions(included, versions, Math.max(...plan.slots.map((s) => s.repeat)), plan)
    : [];

  const formula = plan.decision?.formula;
  let savings;
  if (formula?.kind === 'guidance-digest') {
    const aligned = new Set(
      comparisons[0]?.pairs.filter((p) => p.status === '已对齐').map(groupKey),
    );
    savings = guidanceSavings(
      contrasts.filter((pair) => aligned.has(pair.group)),
      formula,
    );
  }
  return { groups, contrasts, comparisons, savings, measurementGap, included: included.length };
}

// 新配对只核本对正文。恢复时重核截止前全部配对，不因未到的轮次否决。
export function pairStop(dir, plan, state, position) {
  const measure = plan.decision.formula.kind === 'guidance-digest';
  const decide = plan.decision.mode === 'decide';
  const scored = Object.keys(state.scores).map(Number);
  if (!scored.length) return;
  const group = position === undefined ? null : groupKey(plan.slots[position]);
  const current = (i) => !group || groupKey(plan.slots[i]) === group;
  if (group && scored.filter(current).length < versionGroups(plan.purpose).length) return;
  const samples = new Map();
  for (const i of scored) {
    if (!decide && !current(i)) continue;
    const verify = current(i) ? readScore : boundScore;
    samples.set(i, verify(dir, plan, i, state, state.ledger.registration));
  }
  const { comparisons, savings, measurementGap } = pairedResults(
    dir,
    plan,
    samples,
    [],
    measure ? plan : undefined,
    position,
  );
  // 整对条件失效不能归因于产品，单项不可比仍按候选判据处理。
  for (const { pairs, blockers } of comparisons) {
    if (!pairs.length) return { stop: blockers[0] };
    const invalid = pairs.find((p) => p.status === '不可比');
    if (invalid) return { stop: invalid.reason };
  }
  if (measurementGap) return { stop: measurementGap };
  if (scored.length === plan.slots.length || plan.purpose !== 'candidate') return;
  const assessment = candidateDecision(plan, comparisons, false, savings);
  if (decide && assessment.rejection) return { stop: assessment.rejection };
  // 首组已有核验点。后续只暂停本次新发现的前提争议，恢复不改变未决原判。
  if (!state.ledger.firstPairChecked || state.phase === 'paused' || !assessment.gap) return;
  for (const pair of comparisons[0].pairs) {
    if (group && groupKey(pair) !== group) continue;
    const row = pair.changes.find(
      (r) => r.status === '未决' && (r.before?.required !== false || r.after?.required !== false),
    );
    if (row) return { pause: [groupKey(pair), row.rule, row.responsibility, row.reason].join(' ') };
  }
}

// 仅核验已发布的结果。旧格式允许核对可读的原件和用量，不替它补发会话或补作新判。
export async function batchReport(dir, plan, state, readingPlan = plan) {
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
  const cutoff = state.stop && new Set(state.stop.scored ?? []);
  const valid = cutoff ? new Map([...samples].filter(([i]) => cutoff.has(i))) : samples;
  const { groups, contrasts, comparisons, savings, included } = pairedResults(
    dir,
    plan,
    valid,
    blockers,
    readingPlan,
  );
  for (const item of comparisons) blockers.push(...item.blockers);
  const complete = entries.filter((entry) => entry.status === 'complete');
  const interrupted = entries.filter((entry) => entry.status !== 'complete');
  const completed =
    state.phase === 'complete' &&
    included === plan.slots.length &&
    !interrupted.length &&
    !usage.gaps.length;
  const elapsed = Date.parse(state.endedAt ?? state.updatedAt) - Date.parse(state.startedAt);
  const assessment = candidateDecision(plan, comparisons, completed, savings);
  if (assessment?.rejection) blockers.push(assessment.rejection);
  if (assessment?.gap) blockers.push(assessment.gap);
  const declined = comparisons.some((c) =>
    c.pairs.some((p) => p.changes.some((row) => row.status === '退步')),
  );
  const qualityKnown = completed && !missingEvidence(state.scores);
  const comparable = !comparisons.some((item) => item.blockers.length);
  let qualityMet = null;
  if (assessment) qualityMet = assessment.qualityMet;
  else if (plan.decision) {
    if (declined) qualityMet = false;
    else if (qualityKnown && comparable) qualityMet = true;
  } else if (qualityKnown || (completed && declined)) qualityMet = comparable;
  const goalMet = plan.decision
    ? (assessment?.goalMet ?? null)
    : completed && blockers.length
      ? false
      : null;
  // 计算时保留两侧契约，输出仍由原件回查，不复制所有评分。
  for (const comparison of comparisons)
    for (const pair of comparison.pairs)
      pair.changes = pair.changes.map(({ rule, responsibility, status, reason }) => ({
        rule,
        responsibility,
        status,
        reason,
      }));
  return {
    registration,
    phase: state.phase,
    ...(plan.decision && {
      decision: {
        claim: plan.decision.claim,
        formula: plan.decision.formula.kind,
        mode: plan.decision.mode,
        ...assessment,
        estimateBasis: plan.decision.estimateBasis,
        forecast: plan.budget.forecast,
        eligibleForAdoption: goalMet === true && qualityMet === true && !blockers.length,
      },
    }),
    reason: state.reason,
    stop: state.stop,
    scopeBasis: plan.decision?.scopeBasis,
    coverage: plan.coverage ?? [],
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
    humanSeconds: plan.decision && !state.ledger.check && !humanSeconds ? null : humanSeconds,
    usage,
    lowerBound: interrupted.length > 0 || usage.gaps.length > 0,
    interrupted,
    verified,
    contrasts,
    comparisons,
    blockers,
    positions: [...samples.values()].map((s) => ({
      position: s.position,
      project: s.project,
      direction: s.direction,
      repeat: s.repeat,
      group: s.group,
      ...(cutoff && !cutoff.has(s.position) && { diagnostic: true }),
      missing: state.scores[s.position].missing,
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
      qualityMet,
      goalMet,
      adopted: false,
    },
  };
}
