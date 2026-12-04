import assert from 'node:assert/strict';
import { access, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { installedVersion, runCommand, setupUpgrade } from './upgrade-fixture.js';

test('Pi user package survives CLI upgrade, repairs missing resources and unregisters on removal', async (t) => {
  const fixture = await setupUpgrade(t);
  const profileAlias = join(fixture.home, 'alias');
  await symlink(fixture.home, profileAlias, 'dir');
  const previousProfile = process.env.PI_CODING_AGENT_DIR;
  t.after(() => {
    if (previousProfile === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousProfile;
  });
  // A first-time Pi profile need not exist yet, including behind a symlinked parent.
  process.env.PI_CODING_AGENT_DIR = join(profileAlias, 'personal');
  const registration = join(fixture.home, 'pi-registration');
  await writeFile(
    join(fixture.bin, 'pi'),
    `#!${process.execPath}
const fs = require('node:fs');
const [command, source] = process.argv.slice(2);
const registration = ${JSON.stringify(registration)};
if (command === 'list') {
  console.log(fs.existsSync(registration)
    ? 'User packages:\\n  ./praxis\\n    ' + fs.readFileSync(registration, 'utf8')
    : 'No packages installed.');
} else if (command === 'install' && source === '--help') {
  console.log('pi install <source> [--no-approve]');
} else if (command === 'install') {
  if (fs.existsSync(registration)) process.exit(2);
  fs.writeFileSync(registration, source);
} else if (command === 'remove' && fs.readFileSync(registration, 'utf8') === source) {
  fs.unlinkSync(registration);
} else process.exit(1);
`,
    { mode: 0o700 },
  );
  const manage = (name: string) =>
    runCommand(fixture, [name, '--client', 'pi', ...(name === 'status' ? [] : ['--yes'])]);
  await manage('install');
  process.env.PI_CODING_AGENT_DIR = join(fixture.home, 'personal');
  const target = await readFile(registration, 'utf8');
  const manifest = JSON.parse(await readFile(join(target, 'package.json'), 'utf8'));
  assert.deepEqual(manifest.pi, { extensions: ['./hooks/pi.js'], skills: ['./skills'] });
  const { default: load }: typeof import('../../src/hooks/pi.js') = await import(
    pathToFileURL(join(target, 'hooks/pi.js')).href
  );
  const sections: Record<string, string> = { existing: 'keep' };
  load({
    on(event, handler) {
      assert.equal(event, 'before_agent_start');
      handler({ systemPrompt: 'Existing instructions', systemPromptOptions: { sections } });
    },
  });
  assert.equal(sections.existing, 'keep');
  for (const name of ['source-guidance', 'source-review']) {
    const path = join(target, 'skills', name, 'SKILL.md');
    assert.ok(sections.praxis.includes(path));
    await access(path);
  }
  assert.match((await manage('install')).stdout, /No changes needed/);
  assert.match((await manage('status')).stdout, /Package registered \(user scope\)/);
  await rm(join(target, 'hooks/reminder.js'));
  assert.match((await manage('status')).stdout, /Extension files: Files missing/);
  await manage('install');
  await access(join(target, 'hooks/reminder.js'));
  await manage('upgrade');
  assert.equal(await installedVersion(target), '0.3.0');
  assert.equal(await readFile(fixture.newEntryLog, 'utf8'), 'started\n');
  assert.equal(await readFile(registration, 'utf8'), target);
  await manage('uninstall');
  await assert.rejects(access(registration), { code: 'ENOENT' });
  await assert.rejects(access(target), { code: 'ENOENT' });
  assert.match((await manage('status')).stdout, /Package not registered/);
});
