import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { join, posix } from 'node:path';
import { sha256 } from './snapshot.mjs';

const root = import.meta.dirname;
const rustDir = join(root, 'rust-index');
let parser;

export function indexServices(files) {
  const index = {
    files: [],
    imports: [],
    definitions: [],
    references: [],
    gaps: [],
    stacks: {},
    routes: [],
    resources: [],
    errors: [],
    workspace: [],
  };
  const python = [];
  const rust = [];
  for (const file of [...files.keys()].sort()) {
    if (/\.pyi?$/.test(file) || posix.basename(file) === 'pyproject.toml')
      python.push([file, files.get(file)]);
    if (file.endsWith('.rs') || posix.basename(file) === 'Cargo.toml')
      rust.push([file, files.get(file)]);
  }
  if (python.length) {
    const rows = run('python', python, 'python3', ['-I', '-S', join(root, 'service_index.py')]);
    if (rows) {
      index.stacks.python = {
        version: 'Python ast ' + rows.version,
        manifests: rows.manifests,
        calibrated: false,
        limits: [
          '仅静态模块、顶层绑定与常用路由写法，未导入应用或解析外部依赖；同名绑定保守留断点',
        ],
      };
    }
  }
  if (rust.length) {
    // Cargo 仅在维护者目录离线构建锁定的解析器，待评项目始终只通过标准输入传入。
    if (!parser) {
      const build = spawnSync(
        'cargo',
        ['build', '--offline', '--locked', '--quiet', '--target-dir', 'target'],
        { cwd: rustDir, encoding: 'utf8', timeout: 90000 },
      );
      if (build.status === 0) parser = join(rustDir, 'target', 'debug', 'source-rust-index');
      else unavailable('rust', rust, build);
    }
    if (parser) {
      const rows = run('rust', rust, parser, []);
      if (rows) {
        index.stacks.rust = {
          version: 'syn 3.0.9 / toml 0.9.12',
          digest: sha256(fs.readFileSync(parser)),
          calibrated: false,
          limits: [
            '只追直接模块与本地路径依赖，不推导类型、组合 use、宏或构建条件，不执行构建脚本',
          ],
        };
        resolveRust(index, files, rows);
      }
    }
  }
  return index;

  function unavailable(stack, entries, result) {
    const diagnostic =
      result.error?.code || result.stderr?.trim().split('\n')[0] || result.signal || result.status;
    const reason = stack + ' 解析器不可用：' + diagnostic;
    index.stacks[stack] = { version: null, calibrated: false, limits: [reason] };
    for (const [file] of entries) {
      index.files.push({ file, status: 'unknown', reason });
      index.gaps.push({ file, line: 1, reason });
    }
  }

  function run(stack, entries, executable, args) {
    const result = spawnSync(executable, args, {
      cwd: root,
      input: JSON.stringify(entries),
      encoding: 'utf8',
      timeout: 20000,
      maxBuffer: 32 * 1024 * 1024,
    });
    if (result.status !== 0) {
      unavailable(stack, entries, result);
      return;
    }
    const rows = JSON.parse(result.stdout);
    for (const field of Object.keys(rows)) {
      if (Array.isArray(index[field])) index[field].push(...rows[field]);
    }
    return rows;
  }
}

function resolveRust(index, files, rows) {
  function gap({ file, line }, reason) {
    index.gaps.push({ file, line, reason });
  }
  for (const entry of rows.workspace) {
    const base = posix.dirname(entry.file);
    for (const dep of entry.dependencies) {
      const manifest = posix.join(base, dep.path, 'Cargo.toml');
      if (/^\/|[:\\]/.test(dep.path) || manifest.startsWith('../')) {
        gap(entry, '本地依赖路径越界 ' + dep.name);
        continue;
      }
      const pkg = rows.workspace.find((w) => w.file === manifest);
      const lib = pkg?.lib ?? 'src/lib.rs';
      if (!pkg || typeof lib !== 'string' || /^\/|[:\\]/.test(lib)) {
        gap(entry, '本地依赖未定位 ' + dep.name);
        continue;
      }
      const target = posix.join(posix.dirname(manifest), lib);
      if (files.has(target)) dep.target = target;
      else gap(entry, '本地库入口未定位 ' + dep.name);
    }
    const build = posix.join(base, 'build.rs');
    if (files.has(build)) gap({ file: build, line: 1 }, '未执行构建脚本');
    if (entry.members == null) continue;
    const exclude = entry.exclude ?? [];
    if (
      !Array.isArray(entry.members) ||
      !Array.isArray(exclude) ||
      !exclude.every((s) => typeof s === 'string')
    ) {
      gap(entry, '工作区成员及排除项必须是数组');
      continue;
    }
    entry.manifests = [];
    for (const member of entry.members) {
      if (typeof member !== 'string' || /(^|\/)\.\.(\/|$)|^\/|[:\\]/.test(member)) {
        gap(entry, '工作区成员路径越界');
        continue;
      }
      const pattern = posix.join(base, member, 'Cargo.toml');
      const matched = rows.workspace.filter(({ file }) => posix.matchesGlob(file, pattern));
      if (!matched.length) gap(entry, '未定位工作区成员 ' + member);
      for (const { file } of matched) {
        if (
          !entry.manifests.includes(file) &&
          !exclude.some((glob) => posix.matchesGlob(file, posix.join(base, glob, 'Cargo.toml')))
        )
          entry.manifests.push(file);
      }
    }
  }
  for (const row of rows.imports) {
    if (row.kind !== 'mod') {
      if (/[{*]/.test(row.specifier)) gap(row, '组合或通配导入未展开');
      continue;
    }
    const parent = posix.dirname(row.file);
    const stem = posix.basename(row.file, '.rs');
    const base = ['lib', 'main', 'mod'].includes(stem) ? parent : posix.join(parent, stem);
    const module = posix.join(base, row.specifier);
    const options = [module + '.rs', module + '/mod.rs'].filter((file) => files.has(file));
    if (options.length === 1) row.target = options[0];
    else gap(row, '模块路径缺失或歧义 ' + row.specifier);
  }
  for (const call of rows.calls) {
    const imports = rows.imports.filter((i) => i.file === call.file);
    let path = call.name;
    const imported = imports.find(
      (i) => i.kind === 'use' && i.specifier.split(/::| as /).at(-1) === path,
    );
    if (imported) path = imported.specifier.split(' as ')[0];
    const parts = path.split('::');
    const name = parts.pop();
    let target = call.file;
    const manifest = rows.workspace
      .filter(({ file }) => !posix.relative(posix.dirname(file), call.file).startsWith('../'))
      .sort((a, b) => b.file.length - a.file.length)[0];
    const dep = manifest?.dependencies.find((d) => d.name === parts[0]);
    if (dep) {
      target = dep.target;
      parts.shift();
    } else if (parts[0] === 'crate' || parts[0] === 'self') parts.shift();
    for (const module of parts) {
      target = rows.imports.find(
        (i) => i.file === target && i.kind === 'mod' && i.specifier === module,
      )?.target;
    }
    const matches = rows.definitions.filter(
      (d) => d.file === target && d.name === name && d.kind === 'function',
    );
    if (matches.length === 1) {
      const { file, line } = matches[0];
      if (imported) imported.target = file;
      index.references.push({ ...call, kind: 'call', definition: { file, line, name } });
    } else if (imported || parts.length) gap(call, '未定位调用 ' + call.name);
  }
}
