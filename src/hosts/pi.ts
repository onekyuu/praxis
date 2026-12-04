import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import type { HostAction, Resource } from '../contracts.js';
import { marketplaceDirectory, marketplaceName } from '../distribution.js';
import type { HostRunner } from '../installation/adapter.js';
import {
  PLUGIN_ICON,
  readPackageVersion,
  readPluginFiles,
  resourcePaths,
  writePluginFiles,
} from './plugin-content.js';

const execute = promisify(execFile);
type PiAction = HostAction | 'list-plugins';

export class PiHostError extends Error {
  constructor(
    readonly code:
      | 'PI_UNAVAILABLE'
      | 'PI_COMMAND_FAILED'
      | 'PI_CAPABILITY_UNAVAILABLE'
      | 'INVALID_HOST_RESPONSE',
    readonly action: PiAction,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

// Pi persists local sources relative to its settings directory. Resolve symlinked parents
// even on a first install, before Pi has created the directory.
function canonicalDirectory(path: string): string {
  try {
    return realpathSync(path);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    return join(canonicalDirectory(dirname(path)), basename(path));
  }
}

function agentDirectory(home: string) {
  return canonicalDirectory(resolve(process.env.PI_CODING_AGENT_DIR || join(home, '.pi', 'agent')));
}

function piInstallRoot(home: string) {
  const root = marketplaceDirectory(home, 'pi');
  // A different Pi settings directory can independently register and remove its package.
  const profile = agentDirectory(home);
  if (
    !process.env.PI_CODING_AGENT_DIR ||
    profile === canonicalDirectory(join(home, '.pi', 'agent'))
  )
    return root;
  return join(root + '-profiles', createHash('sha256').update(profile).digest('hex'));
}

function piPackageFiles(resources: readonly Resource[]) {
  return [
    'package.json',
    PLUGIN_ICON,
    'hooks/pi.js',
    'hooks/reminder.js',
    ...resourcePaths(resources).map(({ destination }) => destination),
  ];
}

async function readPiFiles(resources: readonly Resource[], directory: string, version?: string) {
  version ??= await readPackageVersion(directory);
  const files = await readPluginFiles('pi', resources, directory, version);
  files.set(
    'package.json',
    JSON.stringify(
      {
        name: marketplaceName,
        version,
        type: 'module',
        pi: { extensions: ['./hooks/pi.js'], skills: ['./skills'] },
      },
      null,
      2,
    ) + '\n',
  );
  return files;
}

export function piRunner(home: string): HostRunner {
  const directory = agentDirectory(home);
  return async (args) => {
    const { stdout, stderr } = await execute('pi', args, {
      timeout: 30000,
      env: { ...process.env, PI_CODING_AGENT_DIR: directory },
    });
    // Pi can exit successfully after ignoring unreadable settings.
    if (stderr.includes('Warning (package command, global settings)')) {
      throw new Error('Pi could not read its user package settings.');
    }
    return stdout;
  };
}

async function invoke(run: HostRunner, action: PiAction, args: readonly string[]) {
  try {
    return await run(args);
  } catch (cause) {
    const missing = cause instanceof Error && 'code' in cause && cause.code === 'ENOENT';
    throw new PiHostError(
      missing ? 'PI_UNAVAILABLE' : 'PI_COMMAND_FAILED',
      action,
      'pi ' + args[0],
      { cause },
    );
  }
}

async function registered(root: string, run: HostRunner = piRunner(homedir())) {
  const listing = (await invoke(run, 'list-plugins', ['list', '--no-approve'])).trimEnd();
  if (listing === 'No packages installed.') return false;
  // Pi 1.7 prints the resolved path on its own indented line; sources may be relative.
  const userPackages = /^User packages:\r?\n((?:[ \t]+[^\n]*(?:\n|$))*)/m.exec(listing);
  if (!userPackages) {
    if (listing.startsWith('Project packages:')) return false;
    throw new PiHostError(
      'INVALID_HOST_RESPONSE',
      'list-plugins',
      'Unrecognized pi list response.',
    );
  }
  return userPackages[1].split(/\r?\n/).includes('    ' + join(root, 'plugins', 'praxis'));
}

async function installed(root: string, run?: HostRunner) {
  if (!(await registered(root, run))) return null;
  try {
    const version = await readPackageVersion(join(root, 'plugins', 'praxis'));
    return { version, enabled: true };
  } catch (cause) {
    // Registration can outlive missing package files. Status still offers file repair.
    if (
      cause instanceof Error &&
      cause.cause instanceof Error &&
      'code' in cause.cause &&
      cause.cause.code === 'ENOENT'
    )
      return null;
    throw new PiHostError(
      'INVALID_HOST_RESPONSE',
      'list-plugins',
      'Unreadable Pi package version.',
      { cause },
    );
  }
}

export async function piHookPolicy(target: string, home = homedir()) {
  const directory = agentDirectory(home);
  const settings: unknown = JSON.parse(await readFile(join(directory, 'settings.json'), 'utf8'));
  if (
    settings &&
    typeof settings === 'object' &&
    'packages' in settings &&
    Array.isArray(settings.packages)
  ) {
    for (const entry of settings.packages) {
      if (
        entry &&
        typeof entry.source === 'string' &&
        resolve(directory, entry.source) === target &&
        Array.isArray(entry.extensions) &&
        entry.extensions.length === 0
      )
        return 'disabled' as const;
    }
  }
  return 'unknown' as const;
}

export const piAdapter = {
  marketplace: piInstallRoot,
  manifest: () => undefined,
  files: piPackageFiles,
  validatePackage: readPiFiles,
  async generate(resources: readonly Resource[], root: string, directory: string) {
    const version = await readPackageVersion(directory);
    const files = await readPiFiles(resources, directory, version);
    await writePluginFiles(join(root, 'plugins', 'praxis'), files);
    return version;
  },
  registered,
  installed,
  async attached(root: string, version: string, run?: HostRunner) {
    return (await installed(root, run))?.version === version;
  },
  async checkCommands(actions: readonly HostAction[], run: HostRunner = piRunner(homedir())) {
    if (!actions.includes('install-plugin')) return;
    const help = await invoke(run, 'install-plugin', ['install', '--help']);
    if (!help.includes('--no-approve'))
      throw new PiHostError(
        'PI_CAPABILITY_UNAVAILABLE',
        'install-plugin',
        'pi install --no-approve',
      );
  },
  async apply(
    root: string,
    actions: readonly HostAction[],
    run: HostRunner = piRunner(homedir()),
    before?: (action: HostAction) => Promise<void>,
  ) {
    for (const action of actions) {
      if (action === 'refresh-plugin') continue; // Local packages load directly from the published directory.
      const path = join(root, 'plugins', 'praxis');
      await before?.(action);
      if (action === 'install-plugin') await invoke(run, action, ['install', path, '--no-approve']);
      else if (action === 'uninstall-plugin') {
        await invoke(run, action, ['remove', path, '--no-approve']);
        if (await registered(root, run))
          throw new PiHostError(
            'INVALID_HOST_RESPONSE',
            action,
            'Pi still lists the removed package.',
          );
      }
    }
  },
};
