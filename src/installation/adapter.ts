import { join } from 'node:path';

import { marketplaceDirectory } from '../distribution.js';
import type { ClientId } from '../contracts.js';
import {
  claudeCodePluginFiles,
  generateClaudeCodePlugin,
  readClaudeCodeFiles,
} from '../hosts/claude-code.js';
import {
  ClaudeCodeHostError,
  applyClaudeCodeHostActions,
  checkClaudeCodeInstallCommands,
  getClaudeCodeInstalledPlugin,
  isClaudeCodeMarketplaceRegistered,
  isClaudeCodePluginAttached,
  inspectClaudeCodeSourceUsage,
} from '../hosts/claude-code-lifecycle.js';
import {
  CodexHostError,
  applyCodexHostActions,
  checkCodexInstallCommands,
  codexPluginFiles,
  generateCodexPlugin,
  getCodexInstalledPlugin,
  isCodexMarketplaceRegistered,
  isCodexPluginAttached,
  resolveCodexMarketplaceDirectory,
  resolveCodexMarketplaceManifest,
  validateCodexPackageResources,
} from '../hosts/codex.js';
import { piAdapter, PiHostError, piRunner } from '../hosts/pi.js';

export function isHostError(
  error: unknown,
): error is CodexHostError | ClaudeCodeHostError | PiHostError {
  return (
    error instanceof PiHostError ||
    error instanceof CodexHostError ||
    error instanceof ClaudeCodeHostError
  );
}

export type HostRunner = (args: readonly string[]) => Promise<string>;

const adapters = {
  pi: piAdapter,
  codex: {
    marketplace: resolveCodexMarketplaceDirectory,
    manifest: resolveCodexMarketplaceManifest,
    generate: generateCodexPlugin,
    files: codexPluginFiles,
    validatePackage: validateCodexPackageResources,
    registered: isCodexMarketplaceRegistered,
    attached: isCodexPluginAttached,
    installed: getCodexInstalledPlugin,
    apply: applyCodexHostActions,
    checkCommands: checkCodexInstallCommands,
  },
  'claude-code': {
    marketplace: (home: string) => marketplaceDirectory(home, 'claude-code'),
    manifest: (root: string) => join(root, '.claude-plugin', 'marketplace.json'),
    generate: generateClaudeCodePlugin,
    files: claudeCodePluginFiles,
    validatePackage: readClaudeCodeFiles,
    registered: isClaudeCodeMarketplaceRegistered,
    attached: isClaudeCodePluginAttached,
    installed: getClaudeCodeInstalledPlugin,
    apply: applyClaudeCodeHostActions,
    checkCommands: checkClaudeCodeInstallCommands,
    sourceUsage: inspectClaudeCodeSourceUsage,
  },
};
export function installAdapter(client: ClientId) {
  return adapters[client];
}

export function hostRunner(
  client: ClientId,
  options: {
    homeDirectory: string;
    runPi?: HostRunner;
    runClaude?: HostRunner;
    runCodex?: HostRunner;
  },
) {
  if (client === 'pi') return options.runPi ?? piRunner(options.homeDirectory);
  return client === 'claude-code' ? options.runClaude : options.runCodex;
}

export function pluginDirectory(root: string) {
  return join(root, 'plugins', 'praxis');
}
