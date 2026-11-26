import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Resource } from '../contracts.js';
import {
  readPackageVersion,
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
  const documents = await readPluginDocuments(resources, packageDirectory, 'claude-code');
  documents.set(
    'README.md',
    await readFile(join(packageDirectory, 'content/hosts/claude-code/README.md'), 'utf8'),
  );
  documents.set('LICENSE', await readFile(join(packageDirectory, 'LICENSE'), 'utf8'));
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
