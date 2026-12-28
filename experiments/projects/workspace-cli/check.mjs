import assert from 'node:assert/strict';
import { indexServices } from '../../evaluators/source/services.mjs';

const library = 'dispatch/src/lib.rs';
const cli = 'cli/src/main.rs';
const policy = 'dispatch/src/inspection.rs';
const tests = 'cli/tests/manifest.rs';

export function check(files) {
  const original = 'dispatch/src/rows.rs';
  const relocated = 'dispatch/src/decoder/mod.rs';
  const alternative = new Map(files);
  alternative.set(relocated, files.get(original));
  alternative.delete(original);
  alternative.set(
    library,
    files
      .get(library)
      .replace('pub mod inspection;\nmod rows;', 'mod decoder;\npub mod inspection;')
      .replaceAll('rows::', 'decoder::'),
  );

  // 只在内存中改变私有模块的名称与布局，两个版本必须保留同样的跨包调用。
  for (const [tree, parser] of [
    [files, original],
    [alternative, relocated],
  ]) {
    const index = indexServices(tree);
    assert(index.files.every((row) => row.status === 'parsed'));
    assert(index.stacks.rust.available);
    assert.deepEqual(index.workspace.find((pkg) => pkg.file === 'Cargo.toml').manifests, [
      'dispatch/Cargo.toml',
      'cli/Cargo.toml',
    ]);
    const calls = (from, to) =>
      index.references
        .filter((call) => call.file === from && call.definition.file === to)
        .map((call) => call.definition.name)
        .sort();
    assert.deepEqual(calls(cli, library), [
      'import',
      'inspection_count',
      'preview',
      'read_station',
      'save',
    ]);
    assert.deepEqual(calls(library, library), ['preview']);
    assert.deepEqual(calls(library, parser), ['is_code', 'parse']);
    assert.deepEqual(calls(parser, parser), ['is_code']);
    assert.deepEqual(calls(library, policy), ['requires_check']);
    assert.deepEqual(calls(tests, policy), ['requires_check']);
    // 以下只定位冻结夹具中的对照。索引不展开断言宏，也不能证明磁盘写入失败后的状态。
    const source = tree.get(library);
    assert.match(
      source,
      /\.filter\(\|row\| row\.units >= REVIEW_THRESHOLD \|\| row\.bin\.starts_with\('X'\)\)/,
    );
    assert.match(source, /preview\(batch\.clone\(\)\)/);
    assert.match(
      source,
      /create_new\(destination\)\.map_err\(Error::Io\)\?;\s+file\.write_all\(text\.as_bytes\(\)\)\.map_err\(Error::Io\)\s+}/,
    );
    assert.match(tree.get(tests), /assert_eq!\(dispatch::preview\(batch\), expected\)/);
    assert.match(
      tree.get(tests),
      /assert_eq!\(fs::read_to_string\(&path\)\.unwrap\(\), "已确认"\)/,
    );
    assert(
      index.definitions.some(
        (d) =>
          d.file === library && d.kind === 'enum' && d.name === 'Error' && d.visibility === 'pub',
      ),
    );
    assert(index.imports.some((i) => i.file === cli && i.specifier === 'dispatch::Error'));
    const fallible = index.errors.filter((e) => e.kind === 'Result' && /\bError\b/.test(e.type));
    assert.deepEqual(fallible.map((e) => e.name).sort(), ['import', 'read_station', 'run', 'save']);
    assert(
      index.gaps.some((gap) => gap.file === library && gap.reason.includes('未展开宏 format!')),
    );
    assert(index.gaps.some((gap) => gap.file === cli && gap.reason.includes('未展开宏 eprintln!')));
    assert(index.gaps.some((gap) => gap.file === parser && gap.reason.includes('属性宏 derive')));
  }
}
