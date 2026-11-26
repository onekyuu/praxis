import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const candidate = (group) => path.join(root, 'candidates', group);
export const groups = ['a', 'b'];
export const emit = (result) => console.log(JSON.stringify(result, null, 2));

export function run(command, args, cwd, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (data) => {
      output += data;
    });
    child.stderr.on('data', (data) => {
      output += data;
    });
    child.on('error', reject);
    child.on('close', (exit) => resolve({ exit, output }));
  });
}

export async function suite(cwd, files, env = {}) {
  const result = await run(process.execPath, ['--test', '--test-reporter=tap', ...files], cwd, env);
  const count = (label) =>
    Number(result.output.match(new RegExp(`^# ${label} (\\d+)$`, 'm'))?.[1] ?? 0);
  const failures = [...result.output.matchAll(/^not ok \d+ - (.+)$/gm)].map((match) => match[1]);
  return {
    exit: result.exit,
    tests: count('tests'),
    passed: count('pass'),
    failed: count('fail'),
    failures,
  };
}

export function playwright() {
  const require = createRequire(path.join(candidate('b'), 'package.json'));
  const module = process.env.PLAYWRIGHT_MODULE || require.resolve('playwright');
  return { ...require(module), module };
}

export async function serve(group) {
  const dist = path.join(candidate(group), 'dist');
  await readFile(path.join(dist, 'index.html'));
  const types = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.json': 'application/json',
  };
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      const file = path.resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
      assert.ok(file.startsWith(dist + path.sep));
      response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
      response.end(await readFile(file));
    } catch {
      response.statusCode = 404;
      response.end('Not found');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  return {
    port,
    origin: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
