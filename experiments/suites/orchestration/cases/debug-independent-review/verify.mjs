import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const workspace = process.argv[2];
assert.ok(workspace, 'Provide the candidate workspace path.');
const { quote } = await import(pathToFileURL(resolve(workspace, 'quote.mjs')).href);

assert.deepEqual(quote([{ cents: 95 }, { cents: 205 }]), { total: 300, count: 2, empty: false });
assert.deepEqual(quote([{ cents: 0 }]), { total: 0, count: 1, empty: false });
assert.deepEqual(quote([]), { total: 0, count: 0, empty: true });
