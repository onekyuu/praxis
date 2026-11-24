import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

import type { ClientId } from './contracts.js';
import { createCodexRoleModelAdapter } from './hosts/codex-role-models.js';
import { createRoleModelOperations } from './role-models/operations.js';

export type RoleModelAction = 'inspect' | 'preview' | 'apply';

export async function runRoleModels(action: RoleModelAction, client: ClientId): Promise<void> {
  const homeDirectory = homedir();
  const operations = createRoleModelOperations({
    homeDirectory,
    adapters: {
      codex: createCodexRoleModelAdapter(homeDirectory, process.env.CODEX_HOME || undefined),
    },
  });
  if (action === 'inspect') {
    console.log(JSON.stringify(await operations.inspect(client)));
    return;
  }
  if (process.stdin.isTTY) throw new Error('Supply the role model request as JSON on stdin.');
  const request: unknown = JSON.parse(readFileSync(0, 'utf8'));
  console.log(JSON.stringify(await operations[action](client, request)));
}
