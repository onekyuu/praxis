import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { marketplaceName } from '../distribution.js';
import type { Resource } from '../contracts.js';
import {
  readPackageVersion,
  PLUGIN_ICON,
  hookFiles,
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
  const files = await readClaudeCodeFiles(resources, packageDirectory, version);
  const pluginDirectory = join(marketplaceDirectory, 'plugins', 'praxis');
  await mkdir(marketplaceDirectory);
  await writePluginFiles(pluginDirectory, files);
  await writeManifest(join(pluginDirectory, '.claude-plugin', 'plugin.json'), {
    name: 'praxis',
    version,
    author: { name: 'Praxis' },
    icon: `./${PLUGIN_ICON}`,
    description: '按项目规范指导源码写法、审查代码差异。',
  });
  await writeManifest(join(marketplaceDirectory, '.claude-plugin', 'marketplace.json'), {
    name: marketplaceName,
    owner: { name: 'Praxis' },
    description: 'Praxis 编码指导与源码审查。',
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
    ...hookFiles('claude-code'),
    ...extraDocuments.map(([, destination]) => destination),
    ...resourcePaths(resources).map(({ destination }) => destination),
  ];
}

export async function readClaudeCodeFiles(
  resources: readonly Resource[],
  packageDirectory: string,
  version?: string,
) {
  const files = await readPluginFiles('claude-code', resources, packageDirectory, version);
  for (const [source, destination] of extraDocuments) {
    files.set(destination, await readPackageFile(packageDirectory, source));
  }
  return files;
}
