import type { ClientId } from '../contracts.js';
import type { CodexHostError } from '../hosts/codex.js';
import type { ClaudeCodeHostError } from '../hosts/claude-code-lifecycle.js';
import { installAdapter, isHostError, type HostRunner } from './adapter.js';
import type { PiHostError } from '../hosts/pi.js';
type HostError = CodexHostError | ClaudeCodeHostError | PiHostError;

export type InstallHostStatus =
  | { readonly state: 'not-checked' | 'source-conflict' | 'unregistered' | 'registered' }
  | {
      readonly state: 'unconfirmed';
      readonly marketplace: 'unconfirmed' | 'registered';
      readonly action: HostError['action'];
      readonly code: HostError['code'];
    }
  | { readonly state: 'enabled' | 'disabled'; readonly version: string };

export async function getInstallHostStatus(
  client: ClientId,
  root: string,
  run?: HostRunner,
): Promise<InstallHostStatus> {
  const adapter = installAdapter(client);
  let marketplace: 'unconfirmed' | 'registered' = 'unconfirmed';
  try {
    if (!(await adapter.registered(root, run))) {
      return { state: 'unregistered' };
    }
    marketplace = 'registered';
    const plugin = await adapter.installed(root, run);
    if (!plugin) {
      return { state: 'registered' };
    }
    return { state: plugin.enabled ? 'enabled' : 'disabled', version: plugin.version };
  } catch (error) {
    if (!isHostError(error) || error.code === 'SOURCE_CONFLICT') {
      throw error;
    }
    return { state: 'unconfirmed', marketplace, action: error.action, code: error.code };
  }
}
