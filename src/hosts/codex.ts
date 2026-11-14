import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import type { Resource } from '../contracts.js';

const PLUGIN_NAME = 'praxis';
const PLUGIN_PATH = `plugins/${PLUGIN_NAME}`;

export function resolveCodexMarketplaceDirectory(homeDirectory = homedir()): string {
  return join(homeDirectory, '.local', 'share', 'praxis', 'codex', 'marketplace');
}

export async function generateCodexPlugin(
  resources: readonly Resource[],
  marketplaceDirectory: string,
  packageDirectory: string,
): Promise<void> {
  const pluginDirectory = join(marketplaceDirectory, PLUGIN_PATH);
  const guidanceDirectory = join(pluginDirectory, 'references', 'guidance');
  const packageJson: unknown = JSON.parse(
    await readFile(join(packageDirectory, 'package.json'), 'utf8'),
  );
  if (
    typeof packageJson !== 'object' ||
    packageJson === null ||
    !('version' in packageJson) ||
    typeof packageJson.version !== 'string' ||
    packageJson.version.length === 0
  ) {
    throw new Error('npm 包的 package.json 缺少有效的 version。');
  }
  const index = await readFile(join(packageDirectory, 'content', 'guidance', 'README.md'), 'utf8');

  // 生成入口仅接收待创建的来源目录，已发布目录由安装流程另行处理。
  await mkdir(marketplaceDirectory);
  await mkdir(guidanceDirectory, { recursive: true });
  await writeFile(join(guidanceDirectory, 'README.md'), index);

  for (const resource of resources) {
    const markdown = await readFile(join(packageDirectory, resource.source), 'utf8');
    if (resource.kind === 'skill') {
      const destination = join(pluginDirectory, 'skills', resource.entry, 'SKILL.md');
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(
        destination,
        markdown.replaceAll('](../../guidance/', '](../../references/guidance/'),
      );
    } else {
      await writeFile(join(guidanceDirectory, `${resource.guidance}.md`), markdown);
    }
  }

  const manifest = {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    name: PLUGIN_NAME,
    version: packageJson.version,
    description: '用于开发、缺陷修复和代码审查的工程规范。',
  };
  await writeFile(join(pluginDirectory, 'plugin.json'), JSON.stringify(manifest, null, 2) + '\n');

  const marketplace = {
    name: 'praxis-local',
    plugins: [
      {
        name: PLUGIN_NAME,
        source: { source: 'local', path: `./${PLUGIN_PATH}` },
        policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
        category: 'Developer Tools',
      },
    ],
  };
  const marketplaceMetadata = join(marketplaceDirectory, '.agents', 'plugins');
  await mkdir(marketplaceMetadata, { recursive: true });
  await writeFile(
    join(marketplaceMetadata, 'marketplace.json'),
    JSON.stringify(marketplace, null, 2) + '\n',
  );
}
