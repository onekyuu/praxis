import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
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

function resolveResourcePath(resource: Resource): string {
  if (resource.kind === 'skill') {
    return join('skills', resource.entry, 'SKILL.md');
  }
  if (resource.kind === 'workflow') {
    return join('references', 'workflows', basename(resource.source));
  }
  return join(GUIDANCE_DIRECTORY, `${resource.guidance}.md`);
}

export function resourcePaths(resources: readonly Resource[]): readonly {
  source: string;
  destination: string;
  replacesSource?: string;
}[] {
  return [
    { source: 'content/guidance/README.md', destination: join(GUIDANCE_DIRECTORY, 'README.md') },
    ...resources.map((resource) => ({
      source: resource.source,
      replacesSource: resource.replacesSource,
      destination: resolveResourcePath(resource),
    })),
  ];
}

export async function writePluginDocuments(
  pluginDirectory: string,
  documents: ReadonlyMap<string, string>,
): Promise<void> {
  for (const [destination, markdown] of documents) {
    const path = join(pluginDirectory, destination);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, markdown);
  }
}

export async function writeManifest(path: string, manifest: object): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(manifest, null, 2) + '\n');
}

export async function readPluginDocuments(
  resources: readonly Resource[],
  packageDirectory: string,
  client: ClientId,
) {
  const paths = resourcePaths(resources);
  const destinations = new Map<string, string>();
  for (const { source, destination, replacesSource } of paths) {
    destinations.set(resolve(packageDirectory, source), destination);
    if (replacesSource) destinations.set(resolve(packageDirectory, replacesSource), destination);
  }
  const documents = new Map<string, string>();
  for (const { source: relativeSource, destination } of paths) {
    const source = resolve(packageDirectory, relativeSource);
    let markdown: string;
    try {
      markdown = await readFile(source, 'utf8');
    } catch (cause) {
      const missing = cause instanceof Error && 'code' in cause && cause.code === 'ENOENT';
      throw new PluginPackageError(
        missing ? 'PACKAGE_RESOURCE_MISSING' : 'PACKAGE_RESOURCE_UNREADABLE',
        relative(packageDirectory, source),
        { cause },
      );
    }
    documents.set(
      destination,
      rewritePluginReferences(
        markdown.replaceAll('--client <client>', `--client ${client}`),
        source,
        destination,
        destinations,
      ),
    );
  }
  return documents;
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
