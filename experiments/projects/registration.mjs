import assert from 'node:assert/strict';
import fs from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { command } from '../native.mjs';
import { readSeal } from '../evaluators/source/batch.mjs';
import { fingerprint, inside, sha256 } from '../evaluators/source/snapshot.mjs';
import { readCalibration } from './calibration.mjs';
import { checkProducts, preflight } from './preflight.mjs';
import { subjects } from './inputs.mjs';
import { executionVersion, validateDecision } from './decision.mjs';
import { schedule } from './schedule.mjs';
import { validateReuse } from './reuse.mjs';
import { prepareBudget } from './budget.mjs';
import { seal } from './checkpoint.mjs';
import { checkMeasurement } from './report.mjs';
import { preflightPosition } from './session.mjs';
import { preflightVerification } from './verification.mjs';

const digest = (path) => sha256(fs.readFileSync(path));
const binary = (name) => fs.realpathSync(command('/usr/bin/which', [name]));

export async function inspectScope(plan, slots) {
  checkProducts(slots, plan.products);
  const scope = subjects.filter((subject) =>
    slots.some((slot) => slot.project === subject.project && slot.direction === subject.direction),
  );
  const result = await preflight(readCalibration(plan.handoff), scope);
  assert(!result.blockers.length, result.blockers.join('，'));
  return result;
}

function tools() {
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
  return {
    runner: fingerprint(files.map((file) => [file, digest(join(import.meta.dirname, file))])),
    git: command('git', ['--version']),
    timeout: digest('/usr/bin/timeout'),
    hookVerifier: digest(join(dirname(binary('praxis')), 'hosts/codex-hook-status.js')),
  };
}

export function sessionOptions(plan, slot, out) {
  const home = process.env.CODEX_HOME || join(homedir(), '.codex');
  const product = slot.group === 'disabled' ? null : plan.products[slot.group];
  return {
    plan,
    slot,
    out,
    product,
    settings: plan.settings,
    agent: binary('codex'),
    client: product?.client ?? home,
    login: fs.realpathSync(join(home, 'auth.json')),
  };
}

async function inspectEnvironment(dir, plan) {
  checkMeasurement(plan);
  const root = fs.mkdtempSync(join(dir, '.preflight-'));
  for (const [position, slot] of plan.slots.entries()) {
    if (slot.repeat !== 1) continue;
    const options = sessionOptions(plan, slot, join(root, String(position)));
    if (options.product)
      assert(
        isAbsolute(options.client) && options.product.client,
        '请登记各版独立客户端模板的绝对路径',
      );
    await preflightPosition(options);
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
    'reuse',
    'decision',
    'purpose',
    'selected',
    'controls',
    'seed',
    'products',
    'settings',
    'handoff',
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
  validateReuse(plan);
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

export function verifyRegistration(dir, batch, plan) {
  assert.equal(plan.execution, executionVersion, '旧格式批次只能核验与另存报告');
  validateReuse(plan);
  validateDecision(plan);
  assert.equal(plan.batch, batch, '登记与批次不符');
  assert.deepEqual(readSeal(dir, 'registration'), plan, '登记已更改');
  assert(Array.isArray(plan.slots), '缺少冻结排程');
  schedule(plan);
  assert.deepEqual(plan.settings.tools, tools(), '执行工具变化');
}

export async function recheck(dir, batch, plan) {
  verifyRegistration(dir, batch, plan);
  const result = await inspectScope(plan, plan.slots);
  assert.deepEqual(plan.coverage, result.checks, '登记责任或校准范围变化');
  for (const key of ['inputs', 'criteria', 'analyzer', 'evidenceVersion'])
    assert.deepEqual(plan.settings[key], result[key], '登记条件变化 ' + key);
  await inspectEnvironment(dir, plan);
}
