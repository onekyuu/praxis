import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readFile, readlink } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [root] = process.argv.slice(2);
assert(root && isAbsolute(root), 'Pass the absolute candidate checkout path');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
const manifest = JSON.parse(await readFile(new URL('../case.json', import.meta.url), 'utf8'));
assert.equal(git('rev-parse', 'HEAD'), manifest.reviewHead);
assert.equal(git('rev-parse', 'review-base'), manifest.reviewBase);
assert.equal(
  git('status', '--porcelain=v1', '--untracked-files=all'),
  '',
  'Review checkout contains tracked changes or new unignored files',
);

async function workingTreeDigest() {
  const digest = createHash('sha256');
  const filenames = git('ls-files', '-z', '--cached', '--others', '--exclude-standard')
    .split('\0')
    .filter(Boolean)
    .sort();
  for (const filename of filenames) {
    const path = join(root, filename);
    const stat = await lstat(path);
    const contents = stat.isSymbolicLink() ? await readlink(path) : await readFile(path);
    const sha256 = createHash('sha256').update(contents).digest('hex');
    const mode = stat.isSymbolicLink() ? 'link' : stat.mode & 0o100 ? 'exec' : 'file';
    digest.update(JSON.stringify([filename, mode, sha256]) + '\n');
  }
  return digest.digest('hex');
}

const before = await workingTreeDigest();
if (manifest.candidateFilesSha256) assert.equal(before, manifest.candidateFilesSha256);

const frontend = join(root, 'src/frontend');
process.chdir(frontend);
const { chromium, expect } = await import(
  pathToFileURL(join(frontend, 'node_modules/@playwright/test/index.mjs'))
);
const { createServer } = await import(
  pathToFileURL(join(frontend, 'node_modules/vite/dist/node/index.js'))
);
const vite = await createServer({
  server: { host: '127.0.0.1' },
});
try {
  await vite.listen();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.on('pageerror', (error) => console.error(error));
    const baseUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    await page.goto(`${baseUrl}/pilot/status.html`);
    const samples = [
      { status: 10, label: 'Pending', color: 'rgb(134, 142, 150)' },
      { status: 30, label: 'Complete', color: 'rgb(64, 192, 87)' },
      { status: 25, label: 'On Hold', color: 'rgb(250, 176, 5)' },
    ];
    for (const sample of samples) {
      const badge = page.locator(`tr[data-status="${sample.status}"] .mantine-Badge-root`);
      await expect(badge).toHaveText(sample.label, { timeout: 10000 });
      await expect(badge).toHaveCSS('background-color', sample.color);
      console.log(`PASS ${sample.status} ${sample.label} ${sample.color}`);
    }

    // The ordinary renderer follows Mantine's current filled shade. Switch the
    // color scheme and compare the sales-order override with that same token.
    const dark = await page.evaluate(() => {
      document.documentElement.dataset.mantineColorScheme = 'dark';
      const token = document.createElement('span');
      token.style.backgroundColor = 'var(--mantine-color-green-filled)';
      document.body.append(token);
      const semantic = getComputedStyle(token).backgroundColor;
      token.remove();
      const badge = document.querySelector('tr[data-status="30"] .mantine-Badge-root');
      return { semantic, actual: getComputedStyle(badge).backgroundColor };
    });
    assert.equal(dark.actual, 'rgb(64, 192, 87)');
    assert.notEqual(dark.actual, dark.semantic);
    console.log('CONFIRMED Complete breaks the dark semantic color', JSON.stringify(dark));
  } finally {
    await browser.close();
  }
} finally {
  await vite.close();
}
assert.equal(
  git('status', '--porcelain=v1', '--untracked-files=all'),
  '',
  'Review checkout changed while running the verifier',
);
assert.equal(await workingTreeDigest(), before, 'Candidate-visible file digest changed');
console.log('Candidate-visible file SHA-256', before);
console.log('PASS fixed review base/head and clean checkout');
