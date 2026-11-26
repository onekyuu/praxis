import { lstat, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import {
  parseRoleModelChange,
  roles,
  nativeRoleName as roleName,
  seatForNativeRole,
  seatPriority,
  type Role,
} from '../role-models/config.js';
import {
  absoluteTarget,
  childTarget,
  withRolePath,
  configPath,
  listConfigDirectory,
  readConfigFile,
  type ConfigTarget,
} from '../role-models/files.js';
import { describeFields, type RoleModelAdapter } from '../role-models/operations.js';
import { requireClaudeRoleChoice } from './claude-role-choice.js';
import {
  claudeRoleName,
  claudeRoleSettings,
  editClaudeRoleMarkdown,
  newClaudeRoleMarkdown,
  parseClaudeRoleMarkdown,
  readClaudeRoleName,
  requireClaudeRoleSafety,
} from './claude-role-markdown.js';

export interface ClaudeRoleModelOptions {
  readonly configDirectory?: string;
  readonly projectDirectory?: string;
  /** Directory containing managed-settings.json; agents live in .claude/agents below it. */
  readonly managedDirectory?: string;
  readonly env?: NodeJS.ProcessEnv;
  /** Names verified by the caller in the current session's --agents definitions. */
  readonly sessionRoleNames?: readonly string[];
  /** Directories verified by the caller as loaded through --add-dir or /add-dir. */
  readonly additionalDirectories?: readonly string[];
}

export function createClaudeRoleModelAdapter(
  homeDirectory: string,
  options: ClaudeRoleModelOptions = {},
): RoleModelAdapter & { readonly agentsDirectory: string } {
  const env = options.env ?? process.env;
  const configured = options.configDirectory ?? env.CLAUDE_CONFIG_DIR;
  const directory = configured
    ? childTarget(absoluteTarget(homeDirectory, configured, 'CLAUDE_CONFIG_DIR'), 'agents')
    : { root: homeDirectory, segments: ['.claude', 'agents'] };

  async function* shadowDirectories(): AsyncGenerator<ConfigTarget> {
    const managed = options.managedDirectory ?? defaultManagedDirectory();
    yield childTarget(
      childTarget(absoluteTarget(homeDirectory, managed, 'managed directory'), '.claude'),
      'agents',
    );
    if (options.projectDirectory) {
      let current = resolve(options.projectDirectory);
      while (true) {
        yield childTarget(
          childTarget(absoluteTarget(homeDirectory, current, 'project directory'), '.claude'),
          'agents',
        );
        if (await exists(join(current, '.git'))) break;
        const parent = dirname(current);
        if (parent === current) break;
        current = parent;
      }
    }
    for (const added of options.additionalDirectories ?? []) {
      yield childTarget(
        childTarget(absoluteTarget(homeDirectory, added, 'additional directory'), '.claude'),
        'agents',
      );
    }
  }

  async function requireNoShadows(nativeRole?: string): Promise<void> {
    for (const name of options.sessionRoleNames ?? []) {
      if (seatForNativeRole(name) && (nativeRole === undefined || name === nativeRole)) {
        throw new Error(`Current session --agents definition conflicts with ${name}.`);
      }
    }
    const userPath = join(await realpath(directory.root), ...directory.segments);
    for await (const scope of shadowDirectories()) {
      // A project launched at HOME can point at the same user agents directory.
      if (join(await realpath(scope.root), ...scope.segments) === userPath) continue;
      for await (const file of roleFiles(scope)) {
        const name = await readRoleName(file);
        if (name && seatForNativeRole(name) && (nativeRole === undefined || name === nativeRole))
          throw roleConflict(file, name);
      }
    }
  }

  return {
    agentsDirectory: configPath(directory),
    confirmationContext: {
      agentsDirectory: configPath(directory),
      managedDirectory: options.managedDirectory ?? defaultManagedDirectory(),
      projectDirectory: options.projectDirectory && resolve(options.projectDirectory),
      additionalDirectories: [...new Set(options.additionalDirectories)].sort(),
      sessionRoleNames: [...new Set(options.sessionRoleNames)].sort(),
    },
    roleName,
    async inventory() {
      await requireNoShadows();
      const seats = [];
      for await (const file of roleFiles(directory)) {
        const canonical = file.segments.length === directory.segments.length + 1;
        const expected = canonical
          ? seatForNativeRole(file.segments.at(-1)!.slice(0, -3))
          : undefined;
        if (!expected) {
          const name = await readRoleName(file);
          if (name && seatForNativeRole(name)) throw roleConflict(file, name);
          continue;
        }
        const source = await readConfigFile(file);
        if (source === null) continue;
        const nativeRole = roleName(expected.role, expected.seat);
        const current = withRolePath(file, () => {
          const document = parseClaudeRoleMarkdown(source);
          requireIdentity(document, nativeRole);
          requireClaudeRoleSafety(document, expected.role);
          return claudeRoleSettings(document);
        });
        seats.push({ ...expected, nativeRole, ...current });
      }
      return seats.sort(
        (a, b) =>
          roles.indexOf(a.role) - roles.indexOf(b.role) ||
          seatPriority(a.seat) - seatPriority(b.seat) ||
          a.seat.localeCompare(b.seat),
      );
    },
    async plan(request, previous, capabilities) {
      const { role, seat, model, effort } = parseRoleModelChange(request);
      if (model === null && previous === undefined) return null;
      const nativeRole = roleName(role, seat);
      const target = childTarget(directory, `${nativeRole}.md`);
      const before = await readConfigFile(target);
      await requireNoShadows(nativeRole);
      for await (const file of roleFiles(directory)) {
        if (configPath(file) !== configPath(target) && (await readRoleName(file)) === nativeRole)
          throw roleConflict(file, nativeRole);
      }
      if (before === null && model === null) return { target, before, after: null, fields: [] };
      return withRolePath(target, () => {
        const document = parseClaudeRoleMarkdown(before ?? newClaudeRoleMarkdown(role, nativeRole));
        requireIdentity(document, nativeRole);
        requireClaudeRoleSafety(document, role);
        const current = claudeRoleSettings(document);
        const nextEffort = effort ?? (previous?.effort === undefined ? undefined : null);
        const effectiveEffort =
          nextEffort === undefined ? current.effort : (nextEffort ?? undefined);
        if (model !== null)
          requireClaudeRoleChoice(nativeRole, model, effectiveEffort, capabilities, env);
        const after = editClaudeRoleMarkdown(document, { model, effort: nextEffort });
        const fields = describeFields(
          { model: current.model, effort: current.effort },
          {
            ...(before === null ? creationFields(document) : {}),
            model: model ?? undefined,
            effort: effectiveEffort,
          },
        );
        return { target, before, after, fields };
      });
    },
  };
}

function defaultManagedDirectory(): string {
  if (process.platform === 'darwin') return '/Library/Application Support/ClaudeCode';
  if (process.platform === 'win32') return 'C:\\Program Files\\ClaudeCode';
  return '/etc/claude-code';
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

async function* roleFiles(directory: ConfigTarget): AsyncGenerator<ConfigTarget> {
  for (const entry of await listConfigDirectory(directory)) {
    const file = childTarget(directory, entry.name);
    if (entry.isSymbolicLink())
      throw new Error(`Unsafe Claude role configuration path: ${configPath(file)}`);
    if (entry.isDirectory()) yield* roleFiles(file);
    else if (entry.isFile() && entry.name.endsWith('.md')) yield file;
  }
}

async function readRoleName(file: ConfigTarget): Promise<string | undefined> {
  const source = await readConfigFile(file);
  if (source === null || !/^---[ \t]*\r?\n/u.test(source)) return undefined;
  return withRolePath(file, () => readClaudeRoleName(source));
}

function creationFields(
  document: ReturnType<typeof parseClaudeRoleMarkdown>,
): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const field of ['name', 'description', 'tools', 'permissionMode']) {
    const value = document.root.get(field);
    if (typeof value !== 'string')
      throw new Error(`Invalid generated Claude role field: ${field}.`);
    fields[field] = value;
  }
  fields.instructions = document.text.slice(document.end).replace(/^---[ \t]*(?:\r?\n|$)/u, '');
  return fields;
}

function roleConflict(file: ConfigTarget, name: string): Error {
  return new Error(`${configPath(file)}: existing Claude definition conflicts with ${name}.`);
}

function requireIdentity(document: ReturnType<typeof parseClaudeRoleMarkdown>, name: string): void {
  if (claudeRoleName(document) !== name)
    throw new Error(`Claude role name does not match ${name}.`);
}
