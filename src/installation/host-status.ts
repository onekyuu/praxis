import {
  CodexHostError,
  getCodexInstalledPlugin,
  isCodexMarketplaceRegistered,
} from '../hosts/codex.js';
import type { StatusOptions } from './local-state.js';

export type InstallHostStatus =
  | { readonly state: 'not-checked' | 'source-conflict' | 'unregistered' | 'registered' }
  | {
      readonly state: 'unconfirmed';
      readonly marketplace: 'unconfirmed' | 'registered';
      readonly action: CodexHostError['action'];
      readonly code: CodexHostError['code'];
    }
  | { readonly state: 'enabled' | 'disabled'; readonly version: string };

export async function getInstallHostStatus(
  root: string,
  runCodex: StatusOptions['runCodex'],
): Promise<InstallHostStatus> {
  let marketplace: 'unconfirmed' | 'registered' = 'unconfirmed';
  try {
    if (!(await isCodexMarketplaceRegistered(root, runCodex))) {
      return { state: 'unregistered' };
    }
    marketplace = 'registered';
    const plugin = await getCodexInstalledPlugin(root, runCodex);
    if (!plugin) {
      return { state: 'registered' };
    }
    return { state: plugin.enabled ? 'enabled' : 'disabled', version: plugin.version };
  } catch (error) {
    if (!(error instanceof CodexHostError) || error.code === 'SOURCE_CONFLICT') {
      throw error;
    }
    return { state: 'unconfirmed', marketplace, action: error.action, code: error.code };
  }
}
