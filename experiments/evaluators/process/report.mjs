import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { loadRun } from './logs.mjs';
import { renderProcess } from './process.mjs';
import { renderUsage } from './usage.mjs';

function validate(manifest) {
  if (!['codex', 'claude'].includes(manifest.host) || !manifest.version || !manifest.root) {
    throw new Error('清单须含 host（codex 或 claude）、version 和 root。');
  }
  const start = Date.parse(manifest.start);
  const end = manifest.end == null ? Infinity : Date.parse(manifest.end);
  if (!Number.isFinite(start) || Number.isNaN(end) || end < start) throw new Error('清单的起止时间无效。');
  if (!Array.isArray(manifest.modules) || manifest.modules.some(module => !module?.path)) {
    throw new Error('清单 modules 须列出各模块的 path。');
  }
  for (const module of manifest.modules) {
    module.clauses ??= [];
    module.version ??= '未知';
  }
}

async function main([input, output, ...extra]) {
  if (!input || !output || extra.length) {
    throw new Error('用法：node report.mjs <本场清单.json> <输出目录>');
  }
  const manifest = JSON.parse(await readFile(input, 'utf8'));
  validate(manifest);
  const run = await loadRun(manifest, dirname(resolve(input)));
  const scoped = run.events.filter(event => !event.baseline);
  const first = scoped.find(event => event.actor === manifest.root);
  const last = scoped.findLast(event => event.actor === manifest.root);
  const bounds = first ? `${first.ref} → ${last.ref}` : '未知';
  const footer = ['','## 本场边界','', `根会话 ${manifest.root} · ${bounds}`];
  if (run.gaps.length) footer.push('', '### 证据缺口', '', ...run.gaps.map(gap => '- ' + gap));
  const processReport = renderProcess(manifest, run) + footer.join('\n') + '\n';
  const usageReport = renderUsage(manifest, run);
  const source = relative(resolve(output), resolve(input)).split('/').map(encodeURIComponent).join('/');
  const sourceNote = `\n证据行号相对于[本场清单](<${source}>)所在目录。\n`;
  await mkdir(output, { recursive: true });
  await writeFile(join(output, 'process.md'), processReport + sourceNote);
  await writeFile(join(output, 'usage.md'), usageReport + sourceNote);
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
