import assert from 'node:assert/strict';
import { test } from 'node:test';

import { changeRoleModel, parseRoleModels } from '../../src/role-models/config.js';

test('starts empty and saves all four roles independently for a client', () => {
  let config = parseRoleModels(null);
  for (const role of ['implement', 'investigate', 'design', 'review'] as const) {
    config = changeRoleModel(config, 'codex', { role, seat: 'primary', model: 'model-a' });
  }
  const saved = parseRoleModels(JSON.stringify(config));
  assert.deepEqual(saved.clients.codex, {
    implement: [{ seat: 'primary', model: 'model-a' }],
    investigate: [{ seat: 'primary', model: 'model-a' }],
    design: [{ seat: 'primary', model: 'model-a' }],
    review: [{ seat: 'primary', model: 'model-a' }],
  });
});

test('updates and clears one seat while keeping seat order and other clients', () => {
  const config = parseRoleModels(
    JSON.stringify({
      version: 1,
      clients: {
        codex: {
          review: [
            { seat: 'primary', model: 'a' },
            { seat: 'alternate', model: 'b' },
          ],
        },
        opencode: { review: [{ seat: 'primary', model: 'provider/model#high' }] },
      },
    }),
  );
  const next = changeRoleModel(config, 'codex', {
    role: 'review',
    seat: 'primary',
    model: 'c',
    effort: 'low',
  });
  assert.deepEqual(next.clients.codex.review, [
    { seat: 'primary', model: 'c', effort: 'low' },
    { seat: 'alternate', model: 'b' },
  ]);
  assert.deepEqual(next.clients.opencode, config.clients.opencode);
  const cleared = changeRoleModel(next, 'codex', { role: 'review', seat: 'primary', model: null });
  assert.deepEqual(cleared.clients.codex.review, [{ seat: 'alternate', model: 'b' }]);
});

test('rejects unknown format versions and malformed or duplicate seats', () => {
  assert.throws(() => parseRoleModels('{"version":2,"clients":{}}'), /version/i);
  const invalidRoles = [
    { review: [{ seat: '../outside', model: 'a' }] },
    {
      review: [
        { seat: 'primary', model: 'a' },
        { seat: 'primary', model: 'b' },
      ],
    },
    { implement: [{ seat: 'alternate', model: 'b' }] },
    { review: [{ seat: 'primary', model: 'a', effort: 1 }] },
  ];
  for (const fields of invalidRoles) {
    assert.throws(() =>
      parseRoleModels(JSON.stringify({ version: 1, clients: { codex: fields } })),
    );
  }
});
