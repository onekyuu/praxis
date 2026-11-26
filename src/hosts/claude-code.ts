import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Resource } from '../contracts.js';
import {
  readPackageVersion,
  PluginPackageError,
  resourcePaths,
  readPluginDocuments,
  writeManifest,
  writePluginDocuments,
} from './plugin-content.js';

export async function generateClaudeCodePlugin(
  resources: readonly Resource[],
  marketplaceDirectory: string,
  packageDirectory: string,
): Promise<string> {
  const version = await readPackageVersion(packageDirectory);
  const documents = await readClaudeCodeDocuments(resources, packageDirectory);
  const pluginDirectory = join(marketplaceDirectory, 'plugins', 'praxis');
  await mkdir(marketplaceDirectory);
  await writePluginDocuments(pluginDirectory, documents);
  await writeManifest(join(pluginDirectory, '.claude-plugin', 'plugin.json'), {
    name: 'praxis',
    version,
    author: { name: 'Praxis' },
    description: '用于开发、缺陷修复和代码审查的工程规范。',
  });
  await writeManifest(join(marketplaceDirectory, '.claude-plugin', 'marketplace.json'), {
    name: 'praxis-local',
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
    ...extraDocuments.map(([, destination]) => destination),
    ...resourcePaths(resources).map(({ destination }) => destination),
  ];
}

export async function readClaudeCodeDocuments(
  resources: readonly Resource[],
  packageDirectory: string,
) {
  const documents = await readPluginDocuments(resources, packageDirectory, 'claude-code');
  for (const [source, destination] of extraDocuments) {
    try {
      documents.set(destination, await readFile(join(packageDirectory, source), 'utf8'));
    } catch (cause) {
      const missing = cause instanceof Error && 'code' in cause && cause.code === 'ENOENT';
      throw new PluginPackageError(
        missing ? 'PACKAGE_RESOURCE_MISSING' : 'PACKAGE_RESOURCE_UNREADABLE',
        source,
        { cause },
      );
    }
  }
  return documents;
}
