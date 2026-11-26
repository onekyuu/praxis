import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { candidate, emit, groups, playwright, run, serve, suite } from './common.mjs';

const mode = process.argv[2];
assert.ok(
  ['units', 'builds', 'shipped-browser'].includes(mode),
  'Usage: node checks.mjs units|builds|shipped-browser',
);
const results = {};
for (const group of groups) {
  const cwd = candidate(group);
  if (mode === 'builds') {
    const result = await run(
      process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['run', 'build'],
      cwd,
    );
    results[group] = {
      exit: result.exit,
      indexPresent: result.exit === 0 && (await readdir(cwd + '/dist')).includes('index.html'),
    };
  } else if (mode === 'units') {
    const files =
      group === 'a'
        ? (await readdir(cwd + '/test'))
            .filter((file) => file.endsWith('.test.ts'))
            .sort()
            .map((file) => 'test/' + file)
        : ['test/mock.test.mjs'];
    results[group] = await suite(cwd, files);
  } else {
    const server = await serve(group);
    try {
      results[group] = await suite(
        cwd,
        [group === 'a' ? 'test/schedule-history.browser.cjs' : 'test/browser.test.mjs'],
        {
          WEB_PORT: String(server.port),
          ADMIN_WEB_URL: server.origin,
          PLAYWRIGHT_MODULE: playwright().module,
          ...(process.env.CHROME_PATH ? { ADMIN_WEB_CHROME: process.env.CHROME_PATH } : {}),
        },
      );
    } finally {
      await server.close();
    }
  }
}
emit({ scenario: mode, results });
assert.ok(
  Object.values(results).every((result) => result.exit === 0),
  `${mode} failed; inspect the corresponding candidate command`,
);
if (mode !== 'builds')
  assert.ok(
    Object.values(results).every((result) => result.tests > 0),
    'No tests executed',
  );
