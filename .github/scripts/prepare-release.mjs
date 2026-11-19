import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

function gitRevision(ref) {
  return execFileSync('git', ['rev-parse', '--verify', ref], { encoding: 'utf8' }).trim();
}

function releaseNotes(version) {
  const prefix = '[' + version + '] - ';
  const sections = readFileSync('CHANGELOG.md', 'utf8')
    .split(/^##[ \t]+/mu)
    .slice(1);
  const matches = sections.filter((section) => {
    const [heading] = section.split('\n', 1);
    return (
      heading.startsWith(prefix) && /^\d{4}-\d{2}-\d{2}$/u.test(heading.slice(prefix.length).trim())
    );
  });
  if (matches.length !== 1) throw new Error('Expected a unique changelog section for ' + version);
  const [, ...body] = matches[0].split('\n');
  const notes = body.join('\n').trim();
  if (!notes) throw new Error('Found an empty changelog section for ' + version);
  return notes;
}

function packRelease({ name, version }, output) {
  mkdirSync(output, { recursive: true });
  // Run outside the source package so npm uses the explicit source path.
  const packs = JSON.parse(
    execFileSync('npm', ['pack', process.cwd(), '--json'], { cwd: output, encoding: 'utf8' }),
  );
  const [archive] = packs;
  if (
    packs.length !== 1 ||
    archive.name !== name ||
    archive.version !== version ||
    typeof archive.filename !== 'string' ||
    basename(archive.filename) !== archive.filename ||
    !archive.filename.endsWith('.tgz') ||
    !statSync(join(output, archive.filename), { throwIfNoEntry: false })?.isFile()
  ) {
    throw new Error('Expected npm pack to produce one archive for ' + name + '@' + version);
  }
  return archive.filename;
}

try {
  const [, , tag, outputPath] = process.argv;
  if (!tag || !/^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u.test(tag)) {
    throw new Error('Expected a stable release tag in vX.Y.Z format');
  }
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
  const { version } = manifest;
  if (tag !== 'v' + version) throw new Error(tag + ' does not match package version ' + version);
  const commit = gitRevision('refs/tags/' + tag + '^{commit}');
  if (gitRevision('HEAD') !== commit) throw new Error('HEAD does not match release tag ' + tag);
  const ancestry = spawnSync('git', ['merge-base', '--is-ancestor', commit, 'origin/main'], {
    encoding: 'utf8',
  });
  if (ancestry.status !== 0) {
    throw ancestry.error ?? new Error('Release tag commit is not in origin/main: ' + commit);
  }
  const notes = releaseNotes(version);
  const output = resolve(outputPath);
  const archive = packRelease(manifest, output);
  writeFileSync(join(output, 'notes.md'), notes + '\n');
  console.log('Prepared ' + archive);
} catch (error) {
  console.error('Release preparation failed: ' + error.message);
  process.exitCode = 1;
}
