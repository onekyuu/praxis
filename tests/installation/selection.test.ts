import assert from 'node:assert/strict';
import test from 'node:test';
import { statSync } from 'node:fs';

import type { ResolvedSelection, Selection } from '../../src/contracts.js';
import { selectResources } from '../../src/installation.js';

test('selects only the develop entry with all bundled guidance', () => {
  const selection: Selection = {
    client: 'codex',
    skills: ['develop'],
    workflows: [],
  };

  const expected: ResolvedSelection = {
    selection: { client: 'codex', skills: ['develop'], workflows: [] },
    entries: ['develop'],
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
        id: 'skill:develop',
        entry: 'develop',
        source: 'content/skills/develop/SKILL.md',
      },
    ],
  };

  const actual = selectResources(selection);

  assert.deepEqual(actual, { ok: true, value: expected });
});

test('selects the develop workflow with all bundled guidance', () => {
  const selection: Selection = { client: 'codex', skills: [], workflows: ['develop'] };

  const result = selectResources(selection);

  assert.ok(result.ok);
  assert.deepEqual(result.value.entries, ['develop']);
  assert.deepEqual(
    result.value.resources.map((resource) => resource.id),
    [
      'guidance:backend',
      'guidance:boundaries',
      'guidance:database',
      'guidance:design',
      'guidance:frontend',
      'guidance:implementation',
      'guidance:modules',
      'guidance:python',
      'guidance:react',
      'guidance:rust',
      'guidance:tdd',
      'guidance:typescript',
      'guidance:verification',
      'guidance:writing',
      'skill:develop',
    ],
  );
});

test('rejects unsupported clients', () => {
  const result = selectResources({
    // @ts-expect-error 模拟 JavaScript 调用传入不受支持的客户端。
    client: 'claude-code',
    skills: ['develop'],
    workflows: [],
  });

  assert.ok(!result.ok);
  assert.equal(result.error.code, 'UNKNOWN_CLIENT');
  assert.deepEqual(result.error.path, ['client']);
});

test('resolves each Codex entry to real bundled files', () => {
  const projectRoot = new URL('../../../', import.meta.url);

  for (const entry of ['develop', 'review', 'debug'] as const) {
    const result = selectResources({ client: 'codex', skills: [entry], workflows: [] });

    assert.ok(result.ok);
    assert.ok(result.value.resources.some((resource) => resource.id === `skill:${entry}`));

    for (const { source } of result.value.resources) {
      assert.ok(statSync(new URL(source, projectRoot)).isFile(), source);
    }
  }
});
