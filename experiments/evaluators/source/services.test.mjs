import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { indexServices } from './services.mjs';

test('缺少解析工具时保留所有输入文件和明确断点', () => {
  // 独立进程没有已缓存的 Rust 解析器。
  const raw = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { indexServices } from './services.mjs';
    console.log(JSON.stringify(indexServices(new Map([['orders.py', ''], ['src/lib.rs', '']]))));
  `,
    ],
    { cwd: import.meta.dirname, env: { PATH: '' }, encoding: 'utf8' },
  );
  const index = JSON.parse(raw);
  for (const stack of ['python', 'rust']) {
    assert.equal(index.stacks[stack].available, false);
    assert.equal(index.stacks[stack].version, null);
  }
  assert.deepEqual(
    index.files.map((item) => [item.file, item.status]),
    [
      ['orders.py', 'unknown'],
      ['src/lib.rs', 'unknown'],
    ],
  );
  assert.equal(index.gaps.length, 2);
  assert(index.gaps.every((gap) => gap.reason.includes('解析器不可用')));
});

test('Python 从路由和别名追到真实定义，保留资源、异常和动态注册，不导入应用', () => {
  const files = new Map([
    [
      'pyproject.toml',
      '[project]\nrequires-python = ">=3.11"\n[project.scripts]\ncli = "app.main:start"',
    ],
    [
      'src/app/main.py',
      [
        'from .store import read as lookup',
        '@router.get("/records")',
        'async def records():',
        '    async with db.session() as session:',
        '        return lookup(session)',
        'path("latest/", records)',
        'app.include_router(getattr(plugin, name))',
        'raise RuntimeError("不得运行")',
      ].join('\n'),
    ],
    [
      'src/app/store.py',
      'def read(session):\n    try: return session.query()\n    except KeyError as exc: raise LookupError() from exc',
    ],
    ['src/app/broken.py', 'def broken(:'],
  ]);
  const result = indexServices(files);
  assert.equal(result.files.length, files.size);
  assert.match(result.stacks.python.version, /Python ast 3\./);
  assert(result.stacks.python.available);
  assert(!Object.hasOwn(result.stacks.python, 'calibrated'));
  assert.equal(result.stacks.python.manifests[0].scripts.cli, 'app.main:start');
  assert.equal(result.imports[0].target, 'src/app/store.py');
  assert.deepEqual(result.references.find((r) => r.name === 'lookup').definition, {
    file: 'src/app/store.py',
    line: 1,
    name: 'read',
  });
  assert.equal(result.references.find((r) => r.kind === 'route').definition.line, 3);
  assert.equal(
    result.routes.find((r) => r.handler === 'records' && r.name === 'router.get').path,
    '/records',
  );
  assert.equal(result.resources[0].line, 4);
  assert(result.errors.some((e) => e.kind === 'ExceptHandler' && e.name === 'KeyError'));
  assert(result.gaps.some((g) => g.line === 7 && g.reason.includes('动态')));
  assert.equal(result.files.find((f) => f.file.endsWith('broken.py')).status, 'unknown');
  assert.deepEqual(indexServices(new Map([...files].reverse())), result);
});

test('Rust 只解析工作区、模块、公开函数及其直接调用，宏、cfg、构建脚本和越界成员均留断点', () => {
  const files = new Map([
    ['Cargo.toml', '[workspace]\nmembers = ["crates/*", "../outside"]'],
    ['crates/store/Cargo.toml', '[package]\nname="store"\nedition="2021"'],
    ['crates/store/build.rs', 'fn main() { panic!("禁止执行构建脚本") }'],
    [
      'crates/store/src/lib.rs',
      [
        'pub mod data;',
        'use crate::data::read as lookup;',
        '#[cfg(feature = "storage")]',
        'pub fn run() -> Result<(), Failure> {',
        '  let fake = "mod none; panic!();";',
        '  lookup()?;',
        '  generated!();',
        '  Ok(())',
        '}',
      ].join('\n'),
    ],
    ['crates/store/src/data.rs', 'pub(crate) fn read() -> Result<(), Failure> { Err(Failure) }'],
    ['crates/store/tests/broken.rs', 'fn broken('],
  ]);
  const index = indexServices(files);
  assert.equal(index.files.length, files.size);
  assert(index.stacks.rust.available);
  assert(!Object.hasOwn(index.stacks.rust, 'calibrated'));
  assert.match(index.stacks.rust.version, /syn 3\.0\.9/);
  assert.deepEqual(index.workspace[0].manifests, ['crates/store/Cargo.toml']);
  assert.equal(index.imports.find((i) => i.kind === 'mod').target, 'crates/store/src/data.rs');
  assert.equal(index.definitions.find((d) => d.name === 'read').visibility, 'pub(crate)');
  assert.equal(
    index.references.find((r) => r.name === 'lookup').definition.file,
    'crates/store/src/data.rs',
  );
  assert(index.errors.some((r) => r.kind === 'Result' && r.name === 'run'));
  assert(index.errors.some((r) => r.kind === '?' && r.line === 6));
  assert(index.errors.some((r) => r.kind === 'Err'));
  assert(index.gaps.some((g) => g.line === 3 && g.reason.includes('cfg')));
  assert(index.gaps.some((g) => g.line === 7 && g.reason.includes('generated')));
  assert(index.gaps.some((g) => g.reason.includes('越界')));
  assert(index.gaps.some((g) => g.reason.includes('构建脚本')));
  assert(!index.gaps.some((g) => g.line === 5));
  assert.equal(index.files.find((f) => f.file.endsWith('broken.rs')).status, 'unknown');
  assert.deepEqual(indexServices(new Map([...files].reverse())), index);
});

test('服务注册和跨包调用使用实际定义，遮蔽、根外引用与畸形清单单列', () => {
  const index = indexServices(
    new Map([
      ['pyproject.toml', '[project]\nscripts=2020-01-01'],
      ['app/api.py', 'router = APIRouter()\ndef read(): return []'],
      [
        'app/main.py',
        'from .api import router, read\napp.include_router(router, prefix="/v1")\ndef run(read): return read()',
      ],
      ['Cargo.toml', '[workspace]\nmembers=["lib","cli"]'],
      ['lib/Cargo.toml', '[package]\nname="lib"'],
      ['lib/src/lib.rs', 'pub fn read() -> Option<u8> { None }'],
      [
        'cli/Cargo.toml',
        '[package]\nname="cli"\n[dependencies]\nlib = {path="../lib"}\nbad = {path="../../other"}',
      ],
      ['cli/src/main.rs', 'use lib::read; fn main() { read().expect("data"); }'],
    ]),
  );
  assert.equal(index.references.find((r) => r.kind === 'route').definition.name, 'router');
  assert(!index.references.some((r) => r.name === 'read' && r.file === 'app/main.py'));
  assert(index.gaps.some((g) => g.reason.includes('遮蔽')));
  assert.equal(index.files.find((f) => f.file === 'pyproject.toml').status, 'unknown');
  assert(index.gaps.some((g) => g.reason.includes('本地依赖路径越界')));
  assert.equal(index.references.find((r) => r.name === 'read').definition.file, 'lib/src/lib.rs');
  assert(index.errors.some((e) => e.kind === 'Option'));
  assert(index.errors.some((e) => e.kind === 'expect'));
});
