import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { ClientId, Resource } from '../contracts.js';

export class PluginPackageError extends Error {
  constructor(
    readonly code:
      | 'INVALID_PACKAGE_VERSION'
      | 'PACKAGE_RESOURCE_MISSING'
      | 'PACKAGE_RESOURCE_UNREADABLE'
      | 'INVALID_PLUGIN_REFERENCE',
    readonly detail: string,
    options?: ErrorOptions,
  ) {
    super(`${code}: ${detail}`, options);
    this.name = 'PluginPackageError';
  }
}

export async function readPackageVersion(packageDirectory: string): Promise<string> {
  let packageJson: unknown;
  try {
    packageJson = JSON.parse(await readFile(join(packageDirectory, 'package.json'), 'utf8'));
  } catch (cause) {
    throw new PluginPackageError('INVALID_PACKAGE_VERSION', 'package.json', { cause });
  }
  if (
    typeof packageJson !== 'object' ||
    packageJson === null ||
    !('version' in packageJson) ||
    typeof packageJson.version !== 'string' ||
    packageJson.version.trim().length === 0
  ) {
    throw new PluginPackageError('INVALID_PACKAGE_VERSION', 'package.json');
  }
  return packageJson.version;
}

const GUIDANCE_DIRECTORY = join('references', 'guidance');
export const PLUGIN_ICON = 'assets/icon.png';

export async function readPackageFile(packageDirectory: string, source: string): Promise<Buffer> {
  try {
    return await readFile(join(packageDirectory, source));
  } catch (cause) {
    const missing = cause instanceof Error && 'code' in cause && cause.code === 'ENOENT';
    throw new PluginPackageError(
      missing ? 'PACKAGE_RESOURCE_MISSING' : 'PACKAGE_RESOURCE_UNREADABLE',
      source,
      { cause },
    );
  }
}

function resolveResourcePath(resource: Resource): string {
  if (resource.kind === 'skill') {
    return join('skills', resource.entry, 'SKILL.md');
  }
  return join(GUIDANCE_DIRECTORY, `${resource.guidance}.md`);
}

export function resourcePaths(resources: readonly Resource[]): readonly {
  source: string;
  destination: string;
}[] {
  return [
    { source: 'content/guidance/README.md', destination: join(GUIDANCE_DIRECTORY, 'README.md') },
    ...resources.map((resource) => ({
      source: resource.source,
      destination: resolveResourcePath(resource),
    })),
  ];
}

const sharedHookModules = [
  'actions.js',
  'action-evidence.js',
  'action-findings.js',
  'action-reports.js',
  'delivery.js',
  'delivery-attribution.js',
  'delivery-comparison.js',
  'delivery-hunks.js',
  'delivery-snapshot.js',
  'events.js',
  'guidance.js',
  'paths.js',
  'requests.js',
  'store.js',
  'task-delivery.js',
  'host-input.js',
  'record.mjs',
];

function hookModules(client: ClientId) {
  const adapter =
    client === 'codex'
      ? ['codex.mjs', 'codex-adapter.js', 'codex-patch.js']
      : ['claude-code.mjs', 'claude-code-adapter.js'];
  return [...sharedHookModules, ...adapter].map((name) => 'hooks/' + name);
}

export function hookFiles(client: ClientId) {
  return ['hooks/hooks.json', 'hooks/package.json', ...hookModules(client)];
}

async function addHookFiles(
  files: Map<string, string | Buffer>,
  client: ClientId,
  packageDirectory: string,
) {
  files.set(
    'hooks/hooks.json',
    await readPackageFile(packageDirectory, 'content/hosts/' + client + '/hooks.json'),
  );
  files.set('hooks/package.json', '{"type":"module"}\n');
  for (const destination of hookModules(client)) {
    files.set(destination, await readPackageFile(packageDirectory, 'dist/' + destination));
  }
}

export async function writePluginFiles(
  pluginDirectory: string,
  files: ReadonlyMap<string, string | Buffer>,
): Promise<void> {
  for (const [destination, content] of files) {
    const path = join(pluginDirectory, destination);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
}

export async function writeManifest(path: string, manifest: object): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(manifest, null, 2) + '\n');
}

function addSectionDigests(markdown: string): string {
  const lines = markdown.replaceAll('\r\n', '\n').split('\n');
  const headings: number[] = [];
  let fence = '';
  for (const [index, line] of lines.entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker?.[1].startsWith(fence) && !marker[2].trim()) fence = '';
    } else if (marker) {
      fence = marker[1];
    } else if (/^ {0,3}#{1,6}[ \t]+\S/.test(line)) {
      headings.push(index);
    }
  }
  for (const [index, heading] of headings.entries()) {
    const body = lines
      .slice(heading + 1, headings[index + 1])
      .join('\n')
      .replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, '');
    if (!body.trim()) continue;
    const digest = createHash('sha256').update(body, 'utf8').digest('hex');
    lines[heading] += '\n\n> 正文 SHA-256：`' + digest + '`';
  }
  return lines.join('\n');
}

export async function readPluginFiles(
  client: ClientId,
  resources: readonly Resource[],
  packageDirectory: string,
  packageVersion?: string,
) {
  const paths = resourcePaths(resources);
  const destinations = new Map<string, string>();
  for (const { source, destination } of paths) {
    destinations.set(resolve(packageDirectory, source), destination);
  }
  const files = new Map<string, string | Buffer>();
  for (const { source: relativeSource, destination } of paths) {
    const source = resolve(packageDirectory, relativeSource);
    const markdown = (await readPackageFile(packageDirectory, relativeSource)).toString('utf8');
    const linked = rewritePluginReferences(markdown, source, destination, destinations);
    if (relativeSource === 'content/guidance/README.md') {
      const version = packageVersion ?? (await readPackageVersion(packageDirectory));
      files.set(destination, linked.trimEnd() + '\n\nPraxis 包版本：' + version + '\n');
    } else if (dirname(destination) === GUIDANCE_DIRECTORY) {
      files.set(destination, addSectionDigests(linked));
    } else {
      files.set(destination, linked);
    }
  }
  files.set(PLUGIN_ICON, await readPackageFile(packageDirectory, `content/${PLUGIN_ICON}`));
  await addHookFiles(files, client, packageDirectory);
  return files;
}

function rewritePluginReferences(
  markdown: string,
  source: string,
  destination: string,
  destinations: ReadonlyMap<string, string>,
): string {
  const sourceUrl = pathToFileURL(source);
  return markdown.replace(
    /(\]\(\s*)(?:<([^>]+)>|([^\s)]+))/g,
    (match, opening: string, bracketed: string | undefined, unbracketed: string) => {
      const link = bracketed ?? unbracketed;
      if (/^(?:https?:|mailto:|#)/i.test(link)) {
        return match;
      }

      const localPath = link.split(/[?#]/, 1)[0];
      const targetSource = sourcePathForReference(localPath, sourceUrl);
      const target = targetSource === undefined ? undefined : destinations.get(targetSource);
      if (target === undefined) {
        throw new PluginPackageError('INVALID_PLUGIN_REFERENCE', `${source}: ${link}`);
      }

      const rewritten =
        relative(dirname(destination), target).split(sep).join('/') + link.slice(localPath.length);
      return opening + (bracketed === undefined ? rewritten : `<${rewritten}>`);
    },
  );
}

function sourcePathForReference(path: string, sourceUrl: URL): string | undefined {
  if (path.startsWith('/') || /[:\\]/.test(path)) {
    return undefined;
  }
  try {
    return fileURLToPath(new URL(path, sourceUrl));
  } catch {
    return undefined;
  }
}
