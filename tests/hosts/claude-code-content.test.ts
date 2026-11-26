import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { selectResources } from '../../src/catalog.js';
import { generateClaudeCodePlugin } from '../../src/hosts/claude-code.js';
import { assertDocumentLinks } from './document-links.js';

test('generates a self-contained native Claude Code plugin from the selected resources', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-claude-content-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const marketplaceRoot = join(directory, 'marketplace');
  const packageRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const selected = selectResources({ client: 'claude-code' });
  assert.ok(selected.ok);
  await generateClaudeCodePlugin(selected.value.resources, marketplaceRoot, packageRoot);
  const marketplace = JSON.parse(
    await readFile(join(marketplaceRoot, '.claude-plugin/marketplace.json'), 'utf8'),
  );
  assert.equal(marketplace.name, 'praxis-local');
  assert.ok(marketplace.owner.name);
  assert.deepEqual(marketplace.plugins, [{ name: 'praxis', source: './plugins/praxis' }]);
  const plugin = resolve(marketplaceRoot, marketplace.plugins[0].source);
  const manifest = JSON.parse(await readFile(join(plugin, '.claude-plugin/plugin.json'), 'utf8'));
  assert.equal(manifest.name, 'praxis');
  assert.equal(
    manifest.version,
    JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8')).version,
  );
  const entries = [
    'debug',
    'develop',
    'investigate',
    'review',
    'setup-git',
    'setup-models',
    'setup-project',
    'verify',
  ];
  assert.deepEqual((await readdir(join(plugin, 'skills'))).sort(), entries);
  const documents = (await readdir(plugin, { recursive: true }))
    .filter((p) => p.endsWith('.md'))
    .map((p) => join(plugin, p));
  await assertDocumentLinks(documents);
  for (const entry of entries) {
    const skill = await readFile(join(plugin, 'skills', entry, 'SKILL.md'), 'utf8');
    assert.ok(skill.includes('name: ' + entry));
    assert.ok(skill.includes('../../references/workflows/' + entry + '.md'));
    assert.match(skill, /^description: .+/m);
  }
  const models = await readFile(join(plugin, 'skills/setup-models/SKILL.md'), 'utf8');
  assert.match(models, /explicitly/);
  assert.match(models, /\/praxis:setup-models/);
  for (const filename of documents) {
    const md = await readFile(filename, 'utf8');
    assert.doesNotMatch(
      md,
      /codex-models|--client (?:codex|<client>)|\.codex\/|CODEX_HOME|spawn_agent|wait_agent|model_reasoning_effort|当前 Codex 会话/i,
      filename,
    );
  }
  const setup = await readFile(join(plugin, 'references/workflows/setup-models.md'), 'utf8');
  for (const cmd of ['inspect', 'preview', 'apply'])
    assert.ok(setup.includes('praxis role-models ' + cmd + ' --client claude-code'));
  assert.ok(setup.includes('claude-code-models.md#新会话验证'));

  const host = await readFile(join(plugin, 'references/workflows/claude-code-models.md'), 'utf8');
  const orchestration = await readFile(
    join(plugin, 'references/workflows/orchestration.md'),
    'utf8',
  );
  await t.test(
    'short tasks stay in the main session; native review is read-only and permission-bound',
    () => {
      assert.match(orchestration, /\[宿主角色与能力\]\(claude-code-models.md#查看能力与当前选择\)/);
      assert.match(host, /短任务.*主会话.*自检/);
      assert.match(host, /`Agent`.*`subagent_type`.*`nativeRole`/);
      assert.match(host, /`Read`、`Grep`、`Glob`/);
      assert.match(host, /`Bash`.*写入.*再次委派/);
      assert.match(host, /实施者.*可写文件.*授权/);
      assert.match(host, /`permissionMode`.*`hooks`.*`mcpServers`/);
    },
  );
  await t.test(
    'reviewed changes are refreshed after fixes and required denial blocks dependents',
    () => {
      assert.match(host, /修复后.*新差异.*复审/);
      assert.match(host, /必需.*拒绝.*暂停依赖步骤/);
      assert.match(host, /可选.*自检.*未验证/);
      assert.match(host, /子任务标识.*终态.*产物/);
    },
  );
  await t.test(
    'explicit persistent setup reaches digest-checked CLI and separate configuration scopes',
    () => {
      assert.match(models, /仅为本次任务指定模型/);
      assert.match(models, /普通.*请求.*长期偏好/);
      assert.match(setup, /顶层 `digest`/);
      assert.match(host, /`implement`.*`praxis-implement`/);
      assert.match(host, /`investigate`.*`praxis-investigate`/);
      assert.match(host, /`design`.*`praxis-design`.*`praxis-design-alternate`/);
      assert.match(host, /`review`.*`praxis-review`.*`praxis-review-alternate`/);
      assert.match(host, /保存顺序/);
      assert.match(host, /`CLAUDE_CONFIG_DIR`/);
      assert.match(host, /共享.*偏好分区.*各自.*原生角色/);
      assert.match(host, /`\/agents`.*遮蔽/);
      assert.match(host, /`roleNames`.*同名遮蔽/);
      assert.match(host, /"additionalDirectories": \["\/absolute\/project"\]/);
      assert.match(host, /`apply`.*相同 `session`.*`digest`/);
    },
  );
  await t.test('model and effort precedence is distinct from actual execution evidence', () => {
    assert.match(host, /单次调用.*角色定义.*`CLAUDE_CODE_SUBAGENT_MODEL`.*父模型/);
    assert.match(host, /`CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1`/);
    assert.match(host, /非 fork.*`effort`.*角色档位/);
    assert.match(host, /`CLAUDE_CODE_EFFORT_LEVEL`.*优先/);
    assert.match(host, /`parent_tool_use_id`/);
    assert.match(host, /实际模型.*未知/);
    assert.match(host, /不同实际模型.*多模型/);
  });
});
