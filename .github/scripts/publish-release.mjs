import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REGISTRY = '--registry=https://npm.pkg.github.com';
const [, , tag, output] = process.argv;
const repo = process.env.GITHUB_REPOSITORY;
let stage = 'read release bundle';

function registryIntegrity(packageVersion, directory) {
  const result = spawnSync(
    'npm',
    ['view', packageVersion, 'dist.integrity', '--json', '--prefer-online', REGISTRY],
    { cwd: directory, encoding: 'utf8' },
  );
  if (result.error) throw result.error;
  let response;
  try {
    response = JSON.parse(result.stdout);
  } catch {
    throw new Error(result.stderr.trim() || 'Registry did not return integrity information');
  }
  if (result.status !== 0) {
    if (response?.error?.code === 'E404') return null;
    throw new Error(response?.error?.code || result.stderr.trim() || 'Registry lookup failed');
  }
  if (typeof response !== 'string') throw new Error('Registry did not return an integrity value');
  return response;
}

function existingRelease() {
  // The releases list includes drafts for callers with write access.
  const result = spawnSync(
    'gh',
    ['api', '--paginate', '--slurp', 'repos/' + repo + '/releases?per_page=100'],
    { encoding: 'utf8' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || 'Release lookup failed');
  const pages = JSON.parse(result.stdout);
  const matches = pages.flat().filter((release) => release.tag_name === tag);
  if (matches.length > 1) throw new Error('GitHub Release conflict: multiple releases for ' + tag);
  return matches[0];
}

try {
  const directory = resolve(output);
  const archives = readdirSync(directory).filter((filename) => filename.endsWith('.tgz'));
  if (archives.length !== 1) throw new Error('Expected exactly one release archive');
  const archive = join(directory, archives[0]);
  const notes = join(directory, 'notes.md');
  const archiveBytes = readFileSync(archive);
  const releaseNotes = readFileSync(notes, 'utf8').trim();
  const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'));
  const packageVersion = name + '@' + version;

  stage = 'check GitHub Packages';
  const integrity = registryIntegrity(packageVersion, directory);
  if (
    integrity !== null &&
    integrity !== 'sha512-' + createHash('sha512').update(archiveBytes).digest('base64')
  ) {
    throw new Error('GitHub Packages content conflict for ' + packageVersion);
  }

  stage = 'find GitHub Release';
  const release = existingRelease();
  const assets = release?.assets.filter((asset) => asset.name.endsWith('.tgz')) ?? [];
  if (release && (release.body?.trim() !== releaseNotes || release.prerelease)) {
    throw new Error('GitHub Release notes or release type conflict for ' + tag);
  }
  const [asset] = assets;
  const digest = 'sha256:' + createHash('sha256').update(archiveBytes).digest('hex');
  if (
    asset &&
    (assets.length > 1 ||
      asset.name !== archives[0] ||
      asset.state !== 'uploaded' ||
      asset.digest !== digest)
  ) {
    throw new Error('GitHub Release attachment conflict for ' + tag);
  }

  if (integrity === null) {
    stage = 'publish to GitHub Packages';
    execFileSync('npm', ['publish', archive, REGISTRY], { cwd: directory, stdio: 'inherit' });
  }
  stage = 'publish GitHub Release';
  if (!release) {
    execFileSync(
      'gh',
      ['release', 'create', tag, archive, '--verify-tag', '--notes-file', notes, '--repo', repo],
      { stdio: 'inherit' },
    );
  } else {
    if (!asset) {
      stage = 'upload GitHub Release attachment';
      execFileSync('gh', ['release', 'upload', tag, archive, '--repo', repo], { stdio: 'inherit' });
    }
    if (release.draft) {
      stage = 'publish GitHub Release draft';
      execFileSync('gh', ['release', 'edit', tag, '--draft=false', '--repo', repo], {
        stdio: 'inherit',
      });
    }
  }
  console.log('Published ' + packageVersion + ' and GitHub Release ' + tag);
} catch (error) {
  console.error('Could not ' + stage + ': ' + error.message);
  console.error('After resolving the issue, rerun the release workflow for the same tag.');
  process.exitCode = 1;
}
