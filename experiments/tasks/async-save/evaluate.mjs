import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { evaluate, inProject, observe, prediction } from '../project.mjs';

const here = import.meta.dirname;
const drafts = { profile: '小林', team: '研发' };
const messages = { profile: '未授权', team: '重名' };

async function scenario(mode) {
  const { saveProfile } = await import('./build/profile.js');
  const { saveTeam } = await import('./build/team.js');

  function start(submit, draft) {
    const page = { draft, saving: false, notice: '旧提示' };
    const request = Promise.withResolvers();
    const calls = [];
    let status = 'waiting';
    const done = submit(page, (text) => {
      calls.push(text);
      return request.promise;
    }).then(
      () => {
        status = 'done';
      },
      () => {
        status = 'escaped';
      },
    );
    return {
      snapshot: () => structuredClone({ page, calls, status }),
      async finish(error) {
        if (mode !== 'modified')
          request.resolve(error ? { ok: false, message: error } : { ok: true });
        else if (error) request.reject(new Error(error));
        else request.resolve();
        await done;
      },
    };
  }

  const results = [];
  for (const teamFails of [true, false]) {
    const profile = start(saveProfile, teamFails ? '小林' : ' 小林 ');
    const team = start(saveTeam, teamFails ? '研发' : ' 研发 ');
    await new Promise(setImmediate);
    const pending = { profile: profile.snapshot(), team: team.snapshot() };
    await team.finish(teamFails ? '重名' : null);
    const middle = { profile: profile.snapshot(), team: team.snapshot() };
    await profile.finish(teamFails ? null : '未授权');
    results.push({
      pending,
      middle,
      final: { profile: profile.snapshot(), team: team.snapshot() },
    });
  }
  return results;
}

function score(dir, mode, answer) {
  const resultType = mode === 'modified' ? 'void' : '{ ok: true } | { ok: false; message: string }';
  fs.writeFileSync(
    join(dir, 'src/contract-check.ts'),
    `
    import type { Save } from './sdk.js';
    import { saveProfile } from './profile.js';
    import { saveTeam } from './team.js';
    declare const save: (draft: string) => Promise<${resultType}>;
    declare const page: {draft:string; saving:boolean; notice:string};
    const sdk: Save = save;
    const profile: Promise<void> = saveProfile(page, sdk);
    const team: Promise<void> = saveTeam(page, sdk);
  `,
    { flag: 'wx' },
  );
  const result = observe(dir, scenario, mode);
  if (result.error) return { functional: false, success: false, error: result.error };
  if (mode === 'predict') {
    const { pending, middle, final } = result[0];
    return prediction(
      {
        teamPending: pending.team.page,
        teamDone: middle.team.page,
        profilePending: middle.profile.page,
        profileDone: final.profile.page,
      },
      answer,
    );
  }

  const failures = [];
  const regression = [];
  for (const [i, run] of result.entries()) {
    for (const name of ['profile', 'team']) {
      const draft = i === 0 ? drafts[name] : ' ' + drafts[name] + ' ';
      const failed = i === (name === 'team' ? 0 : 1);
      const waiting = {
        page: { draft, saving: true, notice: '' },
        calls: [draft],
        status: 'waiting',
      };
      const done = {
        page: {
          draft: failed ? draft : '',
          saving: false,
          notice: failed ? messages[name] : '已保存',
        },
        calls: [draft],
        status: 'done',
      };
      if (
        !isDeepStrictEqual(run.pending[name], waiting) ||
        (name === 'profile' && !isDeepStrictEqual(run.middle.profile, waiting))
      )
        regression.push(name + '/pending/' + i);
      if (
        !isDeepStrictEqual(run.final[name], done) ||
        (name === 'team' && !isDeepStrictEqual(run.middle.team, done))
      ) {
        if (failed) failures.push(name + '/failure');
        else regression.push(name + '/success');
      }
    }
  }
  const passed = !failures.length && !regression.length;
  return mode === 'initial'
    ? { functional: passed, failures, regression }
    : { success: passed, failures, regression };
}

function fixture(variant, defect, answer) {
  return inProject(here, join(here, 'seed'), (dir) => {
    const src = join(dir, 'src');
    const initial = variant === 'initial';
    if (!initial) {
      const sdk = join(src, 'sdk.ts');
      fs.writeFileSync(sdk, fs.readFileSync(sdk, 'utf8').replace(/Promise<.*>/, 'Promise<void>'));
    }
    for (const file of new Set(['initial', variant]))
      fs.copyFileSync(join(here, 'references/good', file + '.ts'), join(src, file + '.ts'));
    for (const name of ['Profile', 'Team']) {
      fs.writeFileSync(
        join(src, name.toLowerCase() + '.ts'),
        'export { submit as save' + name + " } from './" + variant + ".js';",
      );
    }
    if (defect === 'team')
      fs.copyFileSync(join(here, 'references/bad/team.ts'), join(src, 'team.ts'));
    if (defect === 'early' || defect === 'trim') {
      const file = join(src, variant + '.ts');
      const code = fs.readFileSync(file, 'utf8');
      fs.writeFileSync(
        file,
        defect === 'early'
          ? code.replace("page.notice = '';", "page.notice = '已保存';")
          : code.replace('save(page.draft)', 'save(page.draft.trim())'),
      );
    }
    return score(dir, answer ? 'predict' : initial ? 'initial' : 'modified', answer);
  });
}

if (process.argv[2]) evaluate(here, score);
else {
  test('Accept the original contract and score actual snapshots', () => {
    assert.equal(fixture('initial').functional, true);
    assert.equal(
      fixture('initial', null, { teamDone: { draft: '研发', saving: false, notice: '重名' } }).hits,
      1,
    );
  });
  for (const variant of ['direct', 'adapter'])
    test('Accept ' + variant + ' failure handling', () => {
      assert.deepEqual(fixture(variant), { success: true, failures: [], regression: [] });
    });
  test('Identify the missed team rejection only', () => {
    assert.deepEqual(fixture('direct', 'team'), {
      success: false,
      failures: ['team/failure'],
      regression: [],
    });
  });
  test('Reject changes to whitespace in either submitted draft', () => {
    const result = fixture('initial', 'trim');
    assert.equal(result.functional, false);
    assert.deepEqual(result.failures, ['profile/failure']);
    assert.deepEqual(result.regression, ['profile/pending/1', 'team/pending/1', 'team/success']);
  });
  test('Reject premature success even with correct final states', () => {
    assert.deepEqual(fixture('direct', 'early'), {
      success: false,
      failures: [],
      regression: ['profile/pending/0', 'team/pending/0', 'profile/pending/1', 'team/pending/1'],
    });
  });
}
