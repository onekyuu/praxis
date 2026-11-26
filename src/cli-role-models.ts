import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute } from 'node:path';

import type { ClientId } from './contracts.js';
import { createClaudeRoleModelAdapter } from './hosts/claude-role-models.js';
import { createCodexRoleModelAdapter } from './hosts/codex-role-models.js';
import { isRecord } from './role-models/config.js';
import { createRoleModelOperations } from './role-models/operations.js';

export type RoleModelAction = 'inspect' | 'preview' | 'apply';

function claudeSessionContext(request: unknown) {
  if (!isRecord(request) || request.session === undefined) return {};
  const session = request.session;
  if (
    !isRecord(session) ||
    Object.keys(session).some((key) => key !== 'roleNames' && key !== 'additionalDirectories')
  ) {
    throw new Error('Expected Claude session roleNames and additionalDirectories.');
  }
  const { roleNames = [], additionalDirectories = [] } = session;
  if (
    !Array.isArray(roleNames) ||
    !roleNames.every((name) => typeof name === 'string' && name.length > 0) ||
    !Array.isArray(additionalDirectories) ||
    !additionalDirectories.every((path) => typeof path === 'string' && isAbsolute(path))
  ) {
    throw new Error(
      'Expected a list of session role names and a list of absolute additional directories.',
    );
  }
  return { sessionRoleNames: roleNames, additionalDirectories };
}

export async function runRoleModels(action: RoleModelAction, client: ClientId): Promise<void> {
  const homeDirectory = homedir();
  let request: unknown;
  if (action !== 'inspect') {
    if (process.stdin.isTTY) throw new Error('Supply the role model request as JSON on stdin.');
    request = JSON.parse(readFileSync(0, 'utf8'));
  }
  const adapter =
    client === 'claude-code'
      ? createClaudeRoleModelAdapter(homeDirectory, {
          projectDirectory: process.cwd(),
          ...claudeSessionContext(request),
        })
      : createCodexRoleModelAdapter(homeDirectory, process.env.CODEX_HOME);
  const operations = createRoleModelOperations({ homeDirectory, adapters: { [client]: adapter } });
  const result =
    action === 'inspect'
      ? await operations.inspect(client)
      : await operations[action](client, request);
  console.log(JSON.stringify(result));
}
