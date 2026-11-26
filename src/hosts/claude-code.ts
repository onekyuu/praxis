import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { marketplaceName } from '../distribution.js';
import type { Resource } from '../contracts.js';
import {
  readPackageVersion,
  PLUGIN_ICON,
  readPackageFile,
  resourcePaths,
  readPluginFiles,
  writeManifest,
  writePluginFiles,
} from './plugin-content.js';

export async function generateClaudeCodePlugin(
  resources: readonly Resource[],
  marketplaceDirectory: string,
  packageDirectory: string,
): Promise<string> {
  const version = await readPackageVersion(packageDirectory);
  const files = await readClaudeCodeFiles(resources, packageDirectory);
  const pluginDirectory = join(marketplaceDirectory, 'plugins', 'praxis');
  await mkdir(marketplaceDirectory);
  await writePluginFiles(pluginDirectory, files);
  await writeManifest(join(pluginDirectory, '.claude-plugin', 'plugin.json'), {
    name: 'praxis',
    version,
    author: { name: 'Praxis' },
    icon: `./${PLUGIN_ICON}`,
    description: '用于开发、缺陷修复和代码审查的工程规范。',
  });
  await writeManifest(join(marketplaceDirectory, '.claude-plugin', 'marketplace.json'), {
    name: marketplaceName,
    owner: { name: 'Praxis' },
    description: '个人安装的 Praxis 工作流和工程规范。',
    plugins: [{ name: 'praxis', source: './plugins/praxis' }],
  });
  return version;
}

const extraDocuments = [
  ['content/hosts/claude-code/README.md', 'README.md'],
  ['LICENSE', 'LICENSE'],
] as const;

export function claudeCodePluginFiles(resources: readonly Resource[]): readonly string[] {
  return [
    '.claude-plugin/plugin.json',
    PLUGIN_ICON,
    ...extraDocuments.map(([, destination]) => destination),
    ...resourcePaths(resources).map(({ destination }) => destination),
  ];
}

export async function readClaudeCodeFiles(
  resources: readonly Resource[],
  packageDirectory: string,
) {
  const files = await readPluginFiles(resources, packageDirectory, 'claude-code');
  for (const [source, destination] of extraDocuments) {
    files.set(destination, await readPackageFile(packageDirectory, source));
  }
  return files;
}
