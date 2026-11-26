import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseClaudeRoleMarkdown,
  readClaudeRoleName,
  claudeRoleName,
  claudeRoleSettings,
  editClaudeRoleMarkdown,
  newClaudeRoleMarkdown,
  requireClaudeRoleSafety,
} from '../../src/hosts/claude-role-markdown.js';

const header = '---\nname: praxis-review\ndescription: Review changes\ntools: Read, Glob, Grep\n';

test('updates model scalars without changing other frontmatter, comments, or body', () => {
  const source = (
    header +
    '# selection\n"model": \'old\' # retain\neffort: high\n' +
    'descriptionExtra: |\n  model: example\ncustom: {enabled: true}\n---\n# Review\nmodel: body\n'
  ).replaceAll('\n', '\r\n');
  const doc = parseClaudeRoleMarkdown(source);
  assert.equal(claudeRoleName(doc), 'praxis-review');
  assert.deepEqual(claudeRoleSettings(doc), { model: 'old', effort: 'high' });
  assert.equal(
    editClaudeRoleMarkdown(doc, { model: 'claude-opus-full', effort: 'medium' }),
    source.replace("'old'", '"claude-opus-full"').replace('effort: high', 'effort: "medium"'),
  );
});

test('adds, clears, and repeats model fields without removing unrelated text', () => {
  const source = header + '# keep\n---\nBody\n';
  const added = editClaudeRoleMarkdown(parseClaudeRoleMarkdown(source), {
    model: 'inherit',
    effort: 'high',
  });
  assert.equal(added, header + '# keep\nmodel: "inherit"\neffort: "high"\n---\nBody\n');
  assert.equal(
    editClaudeRoleMarkdown(parseClaudeRoleMarkdown(added), { model: 'inherit', effort: 'high' }),
    added,
  );
  assert.equal(
    editClaudeRoleMarkdown(parseClaudeRoleMarkdown(added), { model: null, effort: null }),
    source,
  );
  const commented = header + 'model: sonnet # explanation\neffort: high\n---\nBody';
  assert.equal(
    editClaudeRoleMarkdown(parseClaudeRoleMarkdown(commented), { model: null, effort: null }),
    header + '# explanation\n---\nBody',
  );
});

test('reads folded descriptions, quoted keys, and YAML sequence tools', () => {
  const doc = parseClaudeRoleMarkdown(
    '---\n"name": praxis-review\ndescription: >-\n  Review code\n  carefully\ntools:\n  - Read\n  - Grep\nmodel: "inherit"\n---\nBody',
  );
  assert.equal(claudeRoleName(doc), 'praxis-review');
  assert.deepEqual(claudeRoleSettings(doc), { model: 'inherit', effort: undefined });
  requireClaudeRoleSafety(doc, 'review');
});

for (const [name, source] of [
  ['missing frontmatter', 'name: praxis-review'],
  ['missing closing delimiter', header],
  ['duplicate fields', header + 'model: a\nmodel: b\n---\nBody'],
  ['non-map frontmatter', '---\n- name\n---\nBody'],
  ['complex keys', '---\n? [name]\n: praxis-review\n---\nBody'],
  ['alias', header + 'model: &m sonnet\nextra: *m\n---\nBody'],
  ['merge keys', header + '<<: {model: sonnet}\n---\nBody'],
  ['custom tag', header + 'model: !custom sonnet\n---\nBody'],
  ['wrong model type', header + 'model: [sonnet]\n---\nBody'],
  ['empty model', header + 'model: ""\n---\nBody'],
  ['missing description', '---\nname: praxis-review\n---\nBody'],
] as const) {
  test(`rejects ${name} without editing`, () => {
    assert.throws(() => claudeRoleSettings(parseClaudeRoleMarkdown(source)));
  });
}

test('new templates restrict readers while implementers retain edit and test tools', () => {
  for (const role of ['review', 'design', 'investigate', 'implement'] as const) {
    const source = newClaudeRoleMarkdown(role, `praxis-${role}`);
    const doc = parseClaudeRoleMarkdown(source);
    requireClaudeRoleSafety(doc, role);
    assert.equal(claudeRoleName(doc), `praxis-${role}`);
    assert.deepEqual(claudeRoleSettings(doc), { model: undefined, effort: undefined });
    assert.match(
      source,
      role === 'implement' ? /^tools: .*Write.*Edit.*Bash$/m : /^tools: Read, Glob, Grep$/m,
    );
    assert.doesNotMatch(source, /fork|bypassPermissions|acceptEdits/);
  }
});

for (const unsafe of [
  '',
  'tools: Read, Bash\n',
  'tools: Read, Agent\n',
  'tools: Read, mcp__custom\n',
  'tools: Read\nmemory: project\n',
  'tools: Read\nhooks: {}\n',
  'tools: Read\nmcpServers: []\n',
  'tools: Read\npermissionMode: bypassPermissions\n',
  'tools: Read\nfork: true\n',
]) {
  test(`rejects unsafe reader configuration ${JSON.stringify(unsafe)}`, () => {
    const source = '---\nname: praxis-review\ndescription: Review\n' + unsafe + '---\nBody';
    assert.throws(() => requireClaudeRoleSafety(parseClaudeRoleMarkdown(source), 'review'));
  });
}

test('discovers role identity even when unrelated YAML uses anchors or a flow map', () => {
  assert.equal(
    readClaudeRoleName('---\nname: praxis-review\ndescription: &d Review\nextra: *d\n---\nBody'),
    'praxis-review',
  );
  assert.equal(
    readClaudeRoleName('---\n{name: praxis-review, description: Review}\n---\nBody'),
    'praxis-review',
  );
  assert.equal(
    readClaudeRoleName(
      '---\nidentity: &name praxis-review\nname: *name\ndescription: Review\n---\nBody',
    ),
    'praxis-review',
  );
  assert.throws(() => readClaudeRoleName('---\nname: a\nname: b\n---\nBody'));
});

test('clearing a scalar preserves comments between the key and its value', () => {
  const source = header + 'model: # leading\n  sonnet # trailing\n---\nBody';
  assert.equal(
    editClaudeRoleMarkdown(parseClaudeRoleMarkdown(source), { model: null }),
    header + '# leading\n# trailing\n---\nBody',
  );
});

test('discovers a role name inherited from a YAML merge', () => {
  assert.equal(
    readClaudeRoleName(
      '---\ndefaults: &defaults\n  name: praxis-review\n<<: *defaults\ndescription: Review\n---\nBody',
    ),
    'praxis-review',
  );
});

test('reports malformed frontmatter without copying unrelated field values into diagnostics', () => {
  assert.throws(
    () =>
      parseClaudeRoleMarkdown(
        header + 'personal: fixture-secret-value\npersonal: fixture-secret-value\n---\nReview.',
      ),
    (error: Error) => {
      assert.match(error.message, /YAML/);
      assert.doesNotMatch(error.message, /fixture-secret-value/);
      return true;
    },
  );
});
