import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import test from 'node:test';

import type { Selection } from '../../src/contracts.js';
import { selectResources } from '../../src/installation.js';

test('resolves the complete Codex resource set in stable order', () => {
  const selection: Selection = { client: 'codex' };

  const expected = {
    selection: { client: 'codex' },
    entries: [
      'debug',
      'develop',
      'investigate',
      'review',
      'setup-git',
      'setup-models',
      'setup-project',
      'verify',
    ],
    resources: [
      {
        kind: 'guidance',
        id: 'guidance:backend',
        guidance: 'backend',
        source: 'content/guidance/backend.md',
      },
      {
        kind: 'guidance',
        id: 'guidance:boundaries',
        guidance: 'boundaries',
        source: 'content/guidance/boundaries.md',
      },
      {
        kind: 'guidance',
        id: 'guidance:database',
        guidance: 'database',
        source: 'content/guidance/database.md',
      },
      {
        kind: 'guidance',
        id: 'guidance:design',
        guidance: 'design',
        source: 'content/guidance/design.md',
      },
      {
        kind: 'guidance',
        id: 'guidance:frontend',
        guidance: 'frontend',
        source: 'content/guidance/frontend.md',
      },
      {
        kind: 'guidance',
        id: 'guidance:implementation',
        guidance: 'implementation',
        source: 'content/guidance/implementation.md',
      },
      {
        kind: 'guidance',
        id: 'guidance:modules',
        guidance: 'modules',
        source: 'content/guidance/modules.md',
      },
      {
        kind: 'guidance',
        id: 'guidance:python',
        guidance: 'python',
        source: 'content/guidance/python.md',
      },
      {
        kind: 'guidance',
        id: 'guidance:react',
        guidance: 'react',
        source: 'content/guidance/react.md',
      },
      {
        kind: 'guidance',
        id: 'guidance:rust',
        guidance: 'rust',
        source: 'content/guidance/rust.md',
      },
      {
        kind: 'guidance',
        id: 'guidance:tdd',
        guidance: 'tdd',
        source: 'content/guidance/tdd.md',
      },
      {
        kind: 'guidance',
        id: 'guidance:typescript',
        guidance: 'typescript',
        source: 'content/guidance/typescript.md',
      },
      {
        kind: 'guidance',
        id: 'guidance:verification',
        guidance: 'verification',
        source: 'content/guidance/verification.md',
      },
      {
        kind: 'guidance',
        id: 'guidance:writing',
        guidance: 'writing',
        source: 'content/guidance/writing.md',
      },
      {
        kind: 'skill',
        id: 'skill:debug',
        entry: 'debug',
        source: 'content/skills/debug/SKILL.md',
      },
      {
        kind: 'skill',
        id: 'skill:develop',
        entry: 'develop',
        source: 'content/skills/develop/SKILL.md',
      },
      {
        kind: 'skill',
        id: 'skill:investigate',
        entry: 'investigate',
        source: 'content/skills/investigate/SKILL.md',
      },
      {
        kind: 'skill',
        id: 'skill:review',
        entry: 'review',
        source: 'content/skills/review/SKILL.md',
      },
      {
        kind: 'skill',
        id: 'skill:setup-git',
        entry: 'setup-git',
        source: 'content/skills/setup-git/SKILL.md',
      },
      {
        kind: 'skill',
        id: 'skill:setup-models',
        entry: 'setup-models',
        source: 'content/skills/setup-models/SKILL.md',
      },
      {
        kind: 'skill',
        id: 'skill:setup-project',
        entry: 'setup-project',
        source: 'content/skills/setup-project/SKILL.md',
      },
      {
        kind: 'skill',
        id: 'skill:verify',
        entry: 'verify',
        source: 'content/skills/verify/SKILL.md',
      },
      {
        kind: 'workflow',
        id: 'workflow:index',
        workflow: 'index',
        source: 'content/workflows/README.md',
      },
      {
        kind: 'workflow',
        id: 'workflow:orchestration',
        workflow: 'orchestration',
        source: 'content/workflows/orchestration.md',
      },
      {
        kind: 'workflow',
        id: 'workflow:codex-models',
        workflow: 'codex-models',
        source: 'content/workflows/codex-models.md',
      },
      {
        kind: 'workflow',
        id: 'workflow:multi-model',
        workflow: 'multi-model',
        source: 'content/workflows/multi-model.md',
      },
      {
        kind: 'workflow',
        id: 'workflow:debug',
        workflow: 'debug',
        source: 'content/workflows/debug.md',
      },
      {
        kind: 'workflow',
        id: 'workflow:develop',
        workflow: 'develop',
        source: 'content/workflows/develop.md',
      },
      {
        kind: 'workflow',
        id: 'workflow:investigate',
        workflow: 'investigate',
        source: 'content/workflows/investigate.md',
      },
      {
        kind: 'workflow',
        id: 'workflow:review',
        workflow: 'review',
        source: 'content/workflows/review.md',
      },
      {
        kind: 'workflow',
        id: 'workflow:setup-git',
        workflow: 'setup-git',
        source: 'content/workflows/setup-git.md',
      },
      {
        kind: 'workflow',
        id: 'workflow:setup-models',
        workflow: 'setup-models',
        source: 'content/workflows/setup-models.md',
      },
      {
        kind: 'workflow',
        id: 'workflow:setup-project',
        workflow: 'setup-project',
        source: 'content/workflows/setup-project.md',
      },
      {
        kind: 'workflow',
        id: 'workflow:verify',
        workflow: 'verify',
        source: 'content/workflows/verify.md',
      },
    ],
  };

  const actual = selectResources(selection);

  assert.deepEqual(actual, { ok: true, value: expected });
});

test('selects the eight Claude entries, shared guidance and the Claude model workflow', () => {
  const claude = selectResources({ client: 'claude-code' });
  const codex = selectResources({ client: 'codex' });
  assert.ok(claude.ok && codex.ok);
  assert.deepEqual(claude.value.entries, codex.value.entries);
  assert.deepEqual(
    claude.value.resources.map(({ id }) => id),
    codex.value.resources.map(({ id }) =>
      id === 'workflow:codex-models' ? 'workflow:claude-code-models' : id,
    ),
  );
  assert.deepEqual(
    claude.value.resources.filter(({ kind }) => kind === 'guidance'),
    codex.value.resources.filter(({ kind }) => kind === 'guidance'),
  );
});

test('rejects unsupported clients', () => {
  const result = selectResources({
    // @ts-expect-error 模拟 JavaScript 调用传入不受支持的客户端。
    client: 'unknown-client',
  });

  assert.ok(!result.ok);
  assert.equal(result.error.code, 'UNKNOWN_CLIENT');
  assert.deepEqual(result.error.path, ['client']);
});

test('resolves Codex resources to real bundled files', () => {
  const projectRoot = new URL('../../../', import.meta.url);
  const result = selectResources({ client: 'codex' });

  assert.ok(result.ok);
  for (const { source } of result.value.resources) {
    assert.ok(statSync(new URL(source, projectRoot)).isFile(), source);
  }
});
