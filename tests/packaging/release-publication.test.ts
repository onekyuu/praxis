import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

const ENTRY = fileURLToPath(
  new URL('../../../.github/scripts/publish-release.mjs', import.meta.url),
);
const ARCHIVE = 'onekyuu-praxis-0.1.1.tgz';
const NOTES = '### 修复\n\n- 修复刷新。\n';

function releaseFixture(t: TestContext, remote = {}) {
  const root = mkdtempSync(join(tmpdir(), 'praxis-publish-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, 'release');
  const bin = join(root, 'bin');
  const log = join(root, 'calls');
  const state = join(root, 'remote.json');
  mkdirSync(output);
  mkdirSync(bin);
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: '@onekyuu/praxis', version: '0.1.1' }),
  );
  writeFileSync(join(output, ARCHIVE), 'example archive bytes');
  writeFileSync(join(output, 'notes.md'), NOTES);
  writeFileSync(state, JSON.stringify(remote));
  for (const command of ['npm', 'gh']) {
    writeFileSync(
      join(bin, command),
      `#!${process.execPath}
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const args = process.argv.slice(2);
const command = ${JSON.stringify(command)};
const state = JSON.parse(fs.readFileSync(process.env.REMOTE_STATE, 'utf8'));
const save = () => fs.writeFileSync(process.env.REMOTE_STATE, JSON.stringify(state));
const log = (call) => fs.appendFileSync(process.env.CALL_LOG, JSON.stringify(call) + '\\n');
const releaseTag = 'v0.1.1';
const registry = '--registry=https://npm.pkg.github.com';
const asset = (archive) => ({
  name: 'onekyuu-praxis-0.1.1.tgz',
  state: 'uploaded',
  digest: 'sha256:' + createHash('sha256').update(archive).digest('hex'),
});
if (command === 'npm' && args[0] === 'view') {
  if (args[1] !== '@onekyuu/praxis@0.1.1' || args[2] !== 'dist.integrity' || !args.includes(registry)) {
    throw new Error('Unexpected registry query: ' + args.join(' '));
  }
  const code = state.npmError || (!state.integrity && 'E404');
  if (code) {
    console.log(JSON.stringify({ error: { code, summary: 'Registry response' } }));
    process.exit(1);
  }
  console.log(JSON.stringify(state.integrity));
  process.exit(0);
}
if (command === 'gh' && args[0] === 'api') {
  if (!args.includes('repos/onekyuu/praxis/releases?per_page=100') || !args.includes('--slurp')) {
    throw new Error('Unexpected Release query: ' + args.join(' '));
  }
  if (state.githubError) {
    console.error('HTTP 403: Release query denied');
    process.exit(1);
  }
  console.log(JSON.stringify([state.release ? [state.release] : []]));
  process.exit(0);
}
const call = { command, args };
if (command === 'npm' && args[0] === 'publish') {
  call.archive = fs.readFileSync(args[1], 'utf8');
  state.integrity = 'sha512-' + createHash('sha512').update(call.archive).digest('base64');
} else if (command === 'gh' && args[0] === 'release' && args[1] === 'create') {
  call.archive = fs.readFileSync(args[3], 'utf8');
  call.notes = fs.readFileSync(args[args.indexOf('--notes-file') + 1], 'utf8');
  state.release = { tag_name: releaseTag, body: call.notes, draft: false, prerelease: false, assets: [asset(call.archive)] };
  if (state.failCreateOnce) {
    state.failCreateOnce = false;
    state.release.draft = true;
    state.release.assets = [];
    save();
    log(call);
    console.error('Release asset upload failed');
    process.exit(1);
  }
} else if (command === 'gh' && args[0] === 'release' && args[1] === 'upload') {
  call.archive = fs.readFileSync(args[3], 'utf8');
  state.release.assets.push(asset(call.archive));
} else if (command === 'gh' && args[0] === 'release' && args[1] === 'edit') {
  if (!args.includes('--draft=false')) throw new Error('Expected draft publication');
  state.release.draft = false;
} else {
  throw new Error('Unexpected command: ' + command + ' ' + args.join(' '));
}
save();
log(call);
`,
      { mode: 0o700 },
    );
  }
  return {
    archive: join(output, ARCHIVE),
    notes: join(output, 'notes.md'),
    run: () =>
      spawnSync(process.execPath, [ENTRY, 'v0.1.1', output], {
        cwd: root,
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_REPOSITORY: 'onekyuu/praxis',
          REMOTE_STATE: state,
          CALL_LOG: log,
          PATH: bin + delimiter + process.env.PATH,
        },
      }),
    calls: () =>
      existsSync(log)
        ? readFileSync(log, 'utf8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line))
        : [],
  };
}

test('publishes one archive to GitHub Packages and then Releases with the prepared notes', (t) => {
  const release = releaseFixture(t);
  const result = release.run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(release.calls(), [
    {
      command: 'npm',
      args: ['publish', release.archive, '--registry=https://npm.pkg.github.com'],
      archive: 'example archive bytes',
    },
    {
      command: 'gh',
      args: [
        'release',
        'create',
        'v0.1.1',
        release.archive,
        '--verify-tag',
        '--notes-file',
        release.notes,
        '--repo',
        'onekyuu/praxis',
      ],
      archive: 'example archive bytes',
      notes: NOTES,
    },
  ]);
});

test('resumes a draft Release after npm succeeds and only uploads the missing asset', (t) => {
  const release = releaseFixture(t, { failCreateOnce: true });
  const first = release.run();
  assert.equal(first.status, 1, first.stderr);
  assert.match(first.stderr, /publish GitHub Release/u);

  const retry = release.run();
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(release.calls().filter((call) => call.command === 'npm').length, 1);
  assert.deepEqual(
    release
      .calls()
      .slice(2)
      .map((call) => call.args.slice(0, 4)),
    [
      ['release', 'upload', 'v0.1.1', release.archive],
      ['release', 'edit', 'v0.1.1', '--draft=false'],
    ],
  );

  const duplicate = release.run();
  assert.equal(duplicate.status, 0, duplicate.stderr);
  assert.equal(release.calls().length, 4);
});

for (const { name, remote, error } of [
  {
    name: 'registry content differs',
    remote: { integrity: 'sha512-conflicting' },
    error: /GitHub Packages.*conflict/iu,
  },
  {
    name: 'Release attachment differs',
    remote: {
      release: {
        tag_name: 'v0.1.1',
        body: NOTES,
        draft: false,
        prerelease: false,
        assets: [{ name: ARCHIVE, state: 'uploaded', digest: 'sha256:conflicting' }],
      },
    },
    error: /GitHub Release.*conflict/iu,
  },
  { name: 'registry lookup fails', remote: { npmError: 'E503' }, error: /GitHub Packages.*E503/u },
  {
    name: 'Release lookup fails',
    remote: { githubError: true },
    error: /find GitHub Release.*403/u,
  },
]) {
  test('stops before writing to either channel when ' + name, (t) => {
    const release = releaseFixture(t, remote);
    const result = release.run();
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, error);
    assert.deepEqual(release.calls(), []);
  });
}
