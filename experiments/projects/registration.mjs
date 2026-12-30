import assert from 'node:assert/strict';
import fs from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { command, independentInput } from '../native.mjs';
import { projectScorers, readSeal } from '../evaluators/source/batch.mjs';
import { fingerprint, inside, sha256 } from '../evaluators/source/snapshot.mjs';
import { checkProducts, preflight } from './preflight.mjs';
import { subjects } from './inputs.mjs';
import { executionVersion, validateDecision } from './decision.mjs';
import { schedule } from './schedule.mjs';
import { prepareBudget } from './budget.mjs';
import { seal } from './checkpoint.mjs';
import { checkMeasurement } from './report.mjs';
import { preflightPosition } from './session.mjs';
import { preflightVerification } from './verification.mjs';

const digest = (path) => sha256(fs.readFileSync(path));
const binary = (name) => independentInput(command('/usr/bin/which', [name]));

export async function inspectScope(plan, slots) {
  checkProducts(slots, plan.products);
  const scope = subjects.filter((subject) =>
    slots.some((slot) => slot.project === subject.project && slot.direction === subject.direction),
  );
  const result = await preflight(scope);
  assert(!result.blockers.length, result.blockers.join('，'));
  return result;
}

function tools() {
  const implementation = [
    'controller.mjs',
    'worker.mjs',
    'session.mjs',
    'report.mjs',
    ...projectScorers.map((file) => '../evaluators/source/' + file),
  ];
  const files = [
    '../native.mjs',
    '../evaluators/process/event-evidence.mjs',
    ...fs
      .readdirSync(import.meta.dirname)
      .filter(
        (name) =>
          name.endsWith('.mjs') &&
          !name.endsWith('.test.mjs') &&
          !['offline-client.mjs', 'controller-fixture.mjs'].includes(name),
      )
      .sort(),
  ];
  const identity = (names) =>
    fingerprint(names.map((file) => [file, digest(join(import.meta.dirname, file))]));
  return {
    runner: identity(files.filter((file) => !implementation.includes(file))),
    implementation: identity(implementation),
    git: command('git', ['--version']),
    timeout: digest('/usr/bin/timeout'),
    hookVerifier: digest(join(dirname(binary('praxis')), 'hosts/codex-hook-status.js')),
  };
}

export function sessionOptions(plan, slot, out) {
  const home = process.env.CODEX_HOME || join(homedir(), '.codex');
  const product = slot.group === 'disabled' ? null : plan.products[slot.group];
  const client = independentInput(product ? product.client : home);
  return {
    plan,
    slot,
    out,
    product,
    settings: plan.settings,
    agent: binary('codex'),
    client,
    login: independentInput(join(home, 'auth.json')),
  };
}

async function inspectEnvironment(dir, plan) {
  checkMeasurement(plan);
  const root = fs.mkdtempSync(join(dir, '.preflight-'));
  for (const [position, slot] of plan.slots.entries()) {
    if (slot.repeat !== 1) continue;
    await preflightPosition(sessionOptions(plan, slot, join(root, String(position))));
  }
  await preflightVerification(sessionOptions(plan, plan.slots[0], join(root, 'reviewer')));
}

export async function prepare(dir, batch) {
  assert.deepEqual(
    fs.readdirSync(dir).filter((name) => !/^\.preflight-[a-zA-Z0-9]{6}$/.test(name)),
    ['plan.json'],
    '仅接受只含 plan.json 和未发题预检现场的新批次',
  );
  const input = JSON.parse(fs.readFileSync(inside(dir, 'plan.json'), 'utf8'));
  const keys = [
    'decision',
    'purpose',
    'selected',
    'controls',
    'seed',
    'products',
    'settings',
    'budget',
    'concurrency',
    'measurement',
  ];
  for (const key of Object.keys(input)) assert(keys.includes(key), '未知登记字段 ' + key);
  const slots = schedule(input);
  const { model, effort, timeout, reviewer } = input.settings;
  assert.deepEqual(input.settings, { model, effort, timeout, reviewer }, '模型登记字段无效');
  const plan = {
    ...input,
    batch,
    execution: executionVersion,
    concurrency: input.concurrency ?? 1,
    slots,
  };
  validateDecision(plan);
  const budget = prepareBudget(plan);
  const { inputs, criteria, analyzer, evidenceVersion, checks } = await inspectScope(plan, slots);
  plan.coverage = checks;
  const agent = binary('codex');
  plan.settings = {
    model,
    effort,
    timeout,
    reviewer,
    inputs,
    criteria,
    analyzer,
    evidenceVersion,
    client: command(agent, ['--version']),
    binary: digest(agent),
    node: digest(process.execPath),
    permissions: {
      generation: 'workspace-write',
      review: 'read-only',
      verification: 'read-only',
      network: false,
      delegation: false,
      mcp: false,
    },
    tools: tools(),
  };
  await inspectEnvironment(dir, plan);
  seal(dir, 'registration', plan);
  return {
    batch,
    registration: fingerprint(plan),
    scopeBasis: plan.decision.scopeBasis,
    budget,
    slots: slots.length,
    authorizedToLaunch: false,
  };
}

export function verifyRegistration(dir, batch, plan, { implementation, mode }) {
  assert.equal(plan.execution, executionVersion, '旧格式批次只能核验与另存报告');
  assert(
    !Object.hasOwn(plan, 'reuse') && !Object.hasOwn(plan, 'handoff'),
    '正式实验不接受历史批次',
  );
  validateDecision(plan);
  assert.equal(plan.batch, batch, '登记与批次不符');
  assert.deepEqual(readSeal(dir, 'registration'), plan, '登记已更改');
  assert(Array.isArray(plan.slots), '缺少冻结排程');
  schedule(plan);
  const current = tools();
  const original = plan.settings.tools;
  assert.deepEqual(
    { ...current, implementation: original.implementation },
    original,
    '执行工具变化',
  );
  if (mode !== '--resume' && current.implementation !== (implementation ?? original.implementation))
    throw Object.assign(new Error('执行工具变化，首次启动须使用登记版本，已启动批次须显式恢复'), {
      recoverable: true,
    });
  return current.implementation;
}

export async function recheck(dir, batch, plan, mode) {
  const implementation = verifyRegistration(dir, batch, plan, { mode });
  const result = await inspectScope(plan, plan.slots);
  assert.deepEqual(plan.coverage, result.checks, '登记责任范围变化');
  for (const key of ['inputs', 'criteria', 'analyzer', 'evidenceVersion'])
    assert.deepEqual(plan.settings[key], result[key], '登记条件变化 ' + key);
  await inspectEnvironment(dir, plan);
  return implementation;
}
