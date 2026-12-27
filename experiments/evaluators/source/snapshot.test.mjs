import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { compiler, freezeProject, inside, openProject, rubric, scan, sha256 } from './snapshot.mjs';

test('未指定 TypeScript 时在探测文件系统之前停止', (t) => {
  const previous = process.env.ADMIN_WEB_TYPESCRIPT;
  t.after(() => {
    if (previous !== undefined) process.env.ADMIN_WEB_TYPESCRIPT = previous;
  });
  delete process.env.ADMIN_WEB_TYPESCRIPT;
  const exists = t.mock.method(fs, 'existsSync', () => false);
  const read = t.mock.method(fs, 'readFileSync', () => assert.fail('不得尝试加载编译器'));
  assert.throws(compiler, /ADMIN_WEB_TYPESCRIPT.*5\.9\.3/);
  assert.equal(exists.mock.callCount(), 0);
  assert.equal(read.mock.callCount(), 0);
});

test('完整磁盘清单含未跟踪测试、排除理由和起点差异，复算拒绝缺页与篡改', (t) => {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'source-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, 'web');
  fs.mkdirSync(path.join(project, 'dist'), { recursive: true });
  const put = (name, data) => fs.writeFileSync(path.join(project, name), data);
  put('entry.js', 'import "./page"');
  put('page.jsx', 'export const Page = () => <b/>');
  put('extra.test.js', 'throw new Error("禁止执行")');
  const input = {
    directory: 'web',
    version: rubric.version,
    start: {
      'entry.js': sha256('import "./page"'),
      'page.jsx': sha256(''),
      'gone.css': sha256(''),
    },
    tracked: ['entry.js', 'page.jsx'],
  };
  const { inventory, digest } = scan(project, input);
  const frozen = { ...input, inventory, digest };
  assert.deepEqual(
    inventory.map((item) => item.change),
    [undefined, '沿用', '新增', '改动', '未交付'],
  );
  assert.match(inventory[0].excluded, /生成物/);
  assert.equal(inventory[2].untracked, true);
  assert.equal(openProject(root, frozen).files.size, 3);
  assert.throws(() => openProject(root, { rubricVersion: 'role-navigation-v1' }), /旧 R1/);
  assert.throws(
    () => freezeProject(root, { ...input, rubricVersion: 'role-navigation-v1' }),
    /旧 R1/,
  );
  fs.unlinkSync(path.join(project, 'page.jsx'));
  put('entry.js', 'import "./new"');
  put('new.js', '');
  assert.throws(
    () => openProject(root, frozen),
    /摘要变化 entry.js.*未交付 page.jsx.*未登记文件 new.js/,
  );
  for (const name of ['../web', '/web', 'web/../web', 'web\\..']) {
    assert.throws(() => inside(root, name), /路径/);
  }
  fs.symlinkSync(root, path.join(project, 'link'));
  assert.throws(() => scan(project), /符号链接/);
});
