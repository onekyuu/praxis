import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

const ENTRY = fileURLToPath(
  new URL('../../../.github/scripts/prepare-release.mjs', import.meta.url),
);
const RELEASE_NOTES = '### 修复\n\n- 修复插件刷新。';
const CHANGELOG = [
  '# Changelog',
  '## [Unreleased]',
  '- 下一版本的改动。',
  '## [0.1.1] - 2026-11-19',
  RELEASE_NOTES,
  '## [0.1.0] - 2026-11-01',
  '- 首次分发。',
].join('\n\n');

function releaseFixture(t: TestContext, changelog = CHANGELOG, merged = true) {
  const fixture = mkdtempSync(join(tmpdir(), 'praxis-release-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const cwd = join(fixture, 'source');
  const output = join(fixture, 'output');
  mkdirSync(cwd);
  function git(...args: string[]) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }
  git('init', '-b', 'main');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.test',
    'commit',
    '--allow-empty',
    '-m',
    'Initial',
  );
  if (!merged) git('checkout', '-b', 'feature');
  writeFileSync(
    join(cwd, 'package.json'),
    JSON.stringify({ name: '@onekyuu/praxis', version: '0.1.1' }),
  );
  writeFileSync(join(cwd, 'CHANGELOG.md'), changelog);
  git('add', '.');
  git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.test',
    'commit',
    '-m',
    'Prepare release',
  );
  git('update-ref', 'refs/remotes/origin/main', 'refs/heads/main');
  git('tag', 'v0.1.1');
  git('tag', 'v0.1.2');
  git('checkout', '--detach', 'v0.1.1');
  return {
    output,
    prepare: (tag = 'v0.1.1') =>
      spawnSync(process.execPath, [ENTRY, tag, output], {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, npm_config_cache: join(fixture, 'npm-cache') },
      }),
  };
}

test('extracts just the tagged version notes from a commit on main', (t) => {
  const { output, prepare } = releaseFixture(t);
  const result = prepare();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(output).sort(), ['notes.md', 'onekyuu-praxis-0.1.1.tgz']);
  assert.equal(readFileSync(join(output, 'notes.md'), 'utf8').trim(), RELEASE_NOTES);
  const manifest = spawnSync(
    'tar',
    ['-xOzf', join(output, 'onekyuu-praxis-0.1.1.tgz'), 'package/package.json'],
    {
      encoding: 'utf8',
    },
  );
  assert.equal(manifest.status, 0, manifest.stderr);
  assert.equal(JSON.parse(manifest.stdout).version, '0.1.1');
});

const rejectedReleases = [
  {
    name: 'tag differs from the package version',
    tag: 'v0.1.2',
    error: /package version 0\.1\.1/u,
  },
  { name: 'tag uses a prerelease version', tag: 'v0.1.1-rc.1', error: /stable release tag/u },
  { name: 'tag is outside main', merged: false, error: /not in origin\/main/u },
  {
    name: 'version notes are missing',
    changelog: '# Changelog',
    error: /unique changelog section/u,
  },
  {
    name: 'version notes occur twice',
    changelog: CHANGELOG + '\n## [0.1.1] - 2026-11-19\n- Duplicate.',
    error: /unique changelog section/u,
  },
  {
    name: 'version notes are empty',
    changelog: '## [0.1.1] - 2026-11-19\n',
    error: /empty changelog section/u,
  },
];

for (const { name, tag, merged, changelog, error } of rejectedReleases) {
  test('stops release preparation when ' + name, (t) => {
    const { output, prepare } = releaseFixture(t, changelog, merged);
    const result = prepare(tag);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, error);
    assert.equal(result.stdout, '');
    assert.equal(existsSync(output), false);
  });
}
