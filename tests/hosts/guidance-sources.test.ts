import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { localLinks } from './document-links.js';
import { readDecisions } from './guidance-coverage.js';
import { packageRoot } from './source-plugin-fixture.js';

const baseline = 'c15963df2d7cacd9170e8209a71fbd35cfe147e5';
const coverage = join(packageRoot, 'docs/source-guidance-coverage.md');

test('the maintenance ledger classifies every candidate in the documented ranges', async () => {
  const ledger = await readFile(coverage, 'utf8');
  const expected = new Set<string>();
  for (const [, group, start, end] of ledger.matchAll(/\|\s*([A-Z]+)(\d{2})–\1(\d{2})\s*\|/g)) {
    for (let number = Number(start); number <= Number(end); number++) {
      expected.add(group + String(number).padStart(2, '0'));
    }
  }
  const sources = readDecisions(ledger)
    .map((row) => row.source)
    .filter((source) => /^[A-Z]+\d+$/.test(source));
  assert.equal(expected.size, 110);
  assert.deepEqual(new Set(sources), expected);
});

test('the maintenance ledger accounts for every original guidance paragraph', async (t) => {
  const probe = spawnSync('git', ['cat-file', '-e', baseline + '^{commit}'], { cwd: packageRoot });
  if (probe.status !== 0) return t.skip('Historical guidance snapshot is unavailable');
  function original(file: string) {
    return execFileSync('git', ['show', baseline + ':content/guidance/' + file], {
      cwd: packageRoot,
      encoding: 'utf8',
    });
  }
  const files = localLinks(original('README.md')).filter((link) => /^[a-z]+\.md$/.test(link));
  const paragraphs = new Set<string>();
  for (const file of files) {
    const lines = original(file).split('\n');
    for (const [index, line] of lines.entries()) {
      if (line.trim() && !line.startsWith('#')) paragraphs.add(file + ':L' + (index + 1));
    }
  }
  const decisions = readDecisions(await readFile(coverage, 'utf8'));
  assert.deepEqual(
    new Set(decisions.map((row) => row.source).filter((source) => source.includes(':L'))),
    paragraphs,
  );
});
