import { dirname, isAbsolute, parse, relative, resolve, sep } from 'node:path';

import { parseRoleModelChange, roles, validSeat, type Role } from '../role-models/config.js';
import {
  configPath,
  listConfigDirectory,
  readConfigFile,
  type ConfigTarget,
} from '../role-models/files.js';
import { describeFields, type RoleModelAdapter } from '../role-models/operations.js';
import {
  codexRoleName,
  codexRoleSettings,
  editCodexRoleToml,
  legacyCodexRoleFiles,
  parseCodexRoleToml,
} from './codex-role-toml.js';

const instructions = {
  implement: '在获准的文件和任务范围内实施改动，记录验证结果。',
  investigate: '只读核对项目事实和调用契约，报告可复核的证据。',
  design: '在指定范围内交付设计和取舍理由，遵守本次任务的写入授权。',
  review: '只读审查指定差异，保留业务文件、Git 索引和外部状态，提交可复核的发现。',
} satisfies Record<Role, string>;

export function createCodexRoleModelAdapter(
  homeDirectory: string,
  codexHome?: string,
): RoleModelAdapter {
  const directory = agentDirectory(homeDirectory, codexHome);
  const legacyConfig = {
    ...directory,
    segments: [...directory.segments.slice(0, -1), 'config.toml'],
  };

  return {
    roleName,
    async inventory() {
      const declarations = await readLegacyRoles(legacyConfig);
      const seats = [];
      for await (const file of roleFiles(directory)) {
        const filename = file.segments.at(-1);
        const canonical = file.segments.length === directory.segments.length + 1;
        const expected =
          canonical && filename ? seatForNativeRole(filename.slice(0, -5)) : undefined;
        if (!expected) {
          const declaredName = await readRoleName(file);
          if (declaredName && seatForNativeRole(declaredName))
            throw roleConflict(file, declaredName);
          continue;
        }
        const source = await readConfigFile(file);
        if (source === null) continue;
        const nativeRole = roleName(expected.role, expected.seat);
        const current = withRolePath(file, () => {
          const document = parseCodexRoleToml(source);
          requireRoleName(document, nativeRole);
          return codexRoleSettings(document);
        });
        requireUnshadowedRole(nativeRole, file, legacyConfig, declarations, source);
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
      const change = parseRoleModelChange(request);
      const { role, seat, model, effort } = change;
      if (model === null && previous === undefined) return null;

      const nativeRole = roleName(role, seat);
      const target = childTarget(directory, `${nativeRole}.toml`);
      const before = await readConfigFile(target);

      requireUnshadowedRole(
        nativeRole,
        target,
        legacyConfig,
        await readLegacyRoles(legacyConfig),
        before,
      );
      for await (const file of roleFiles(directory)) {
        if (configPath(file) !== configPath(target) && (await readRoleName(file)) === nativeRole) {
          throw roleConflict(file, nativeRole);
        }
      }
      if (before === null && model === null) return { target, before, after: null, fields: [] };

      const source = before ?? newRoleToml(role, nativeRole);
      return withRolePath(target, () => {
        const document = parseCodexRoleToml(source);
        requireRoleName(document, nativeRole);
        const current = codexRoleSettings(document);
        const nextEffort = effort ?? (previous?.effort === undefined ? undefined : null);
        const effectiveEffort =
          nextEffort === undefined ? current.effort : (nextEffort ?? undefined);
        if (
          model !== null &&
          !capabilities.some(
            (choice) =>
              (choice.source === 'session-tool' || choice.source === 'session-run') &&
              choice.model === model &&
              choice.effort === effectiveEffort,
          )
        ) {
          const selection = effectiveEffort === undefined ? model : `${model} / ${effectiveEffort}`;
          throw new Error(`No current Codex session evidence for ${nativeRole}: ${selection}.`);
        }
        const after = editCodexRoleToml(document, {
          model,
          model_reasoning_effort: nextEffort,
        });
        const created =
          before === null
            ? {
                name: nativeRole,
                description: instructions[role],
                developer_instructions: instructions[role],
              }
            : {};
        const fields = describeFields(
          { model: current.model, model_reasoning_effort: current.effort },
          { ...created, model: model ?? undefined, model_reasoning_effort: effectiveEffort },
        );
        return { target, before, after: before === null ? `${after}\n` : after, fields };
      });
    },
  };
}

function agentDirectory(homeDirectory: string, codexHome: string | undefined): ConfigTarget {
  if (codexHome === undefined || codexHome === '') {
    return { root: homeDirectory, segments: ['.codex', 'agents'] };
  }
  if (
    !isAbsolute(codexHome) ||
    codexHome.split(sep).some((part) => part === '.' || part === '..')
  ) {
    throw new Error('CODEX_HOME must be an absolute path without dot components.');
  }
  const absolute = resolve(codexHome);
  const fromHome = relative(homeDirectory, absolute);
  if (isAbsolute(fromHome)) {
    const { root } = parse(absolute);
    return {
      root,
      segments: [...absolute.slice(root.length).split(sep).filter(Boolean), 'agents'],
    };
  }

  // The shared home ancestor can include a system alias, such as /var on macOS.
  let root = resolve(homeDirectory);
  const segments = fromHome.split(sep).filter(Boolean);
  while (segments[0] === '..') {
    root = dirname(root);
    segments.shift();
  }
  return { root, segments: [...segments, 'agents'] };
}

function roleName(role: Role, seat: string): string {
  if (!roles.includes(role) || !validSeat(role, seat)) throw new Error('Invalid Codex role seat.');
  return seat === 'primary' ? `praxis-${role}` : `praxis-${role}-${seat}`;
}

function seatForNativeRole(nativeRole: string): { role: Role; seat: string } | undefined {
  for (const role of roles) {
    const base = `praxis-${role}`;
    if (nativeRole === base) return { role, seat: 'primary' };
    if (nativeRole.startsWith(`${base}-`)) {
      const seat = nativeRole.slice(base.length + 1);
      if (seat !== 'primary' && validSeat(role, seat)) return { role, seat };
    }
  }
  return undefined;
}

function seatPriority(seat: string): number {
  if (seat === 'primary') return 0;
  if (seat === 'alternate') return 1;
  return 2;
}

function childTarget(directory: ConfigTarget, name: string): ConfigTarget {
  return { ...directory, segments: [...directory.segments, name] };
}

async function* roleFiles(directory: ConfigTarget): AsyncGenerator<ConfigTarget> {
  for (const entry of await listConfigDirectory(directory)) {
    const file = childTarget(directory, entry.name);
    if (entry.isDirectory()) yield* roleFiles(file);
    else if (entry.isFile() && entry.name.endsWith('.toml')) yield file;
  }
}

async function readRoleName(file: ConfigTarget): Promise<string | undefined> {
  const source = await readConfigFile(file);
  if (source === null) return undefined;
  try {
    return codexRoleName(parseCodexRoleToml(source));
  } catch {
    // Codex skips malformed definitions during directory discovery.
    return undefined;
  }
}

async function readLegacyRoles(
  file: ConfigTarget,
): Promise<ReadonlyMap<string, string | undefined>> {
  const source = await readConfigFile(file);
  return source === null
    ? new Map()
    : withRolePath(file, () => legacyCodexRoleFiles(parseCodexRoleToml(source)));
}

function requireUnshadowedRole(
  nativeRole: string,
  file: ConfigTarget,
  legacyConfig: ConfigTarget,
  declarations: ReadonlyMap<string, string | undefined>,
  source: string | null,
): void {
  if (!declarations.has(nativeRole)) return;
  const declaredPath = declarations.get(nativeRole);
  if (
    source !== null &&
    declaredPath &&
    resolve(dirname(configPath(legacyConfig)), declaredPath) === configPath(file)
  )
    return;
  throw roleConflict(legacyConfig, nativeRole);
}

function roleConflict(file: ConfigTarget, nativeRole: string): Error {
  return new Error(`${configPath(file)}: existing Codex definition conflicts with ${nativeRole}.`);
}

function requireRoleName(
  document: ReturnType<typeof parseCodexRoleToml>,
  nativeRole: string,
): void {
  if (codexRoleName(document) !== nativeRole) {
    throw new Error(`Codex role name does not match ${nativeRole}.`);
  }
}

function withRolePath<T>(file: ConfigTarget, read: () => T): T {
  try {
    return read();
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`${configPath(file)}: ${reason}`, { cause });
  }
}

function newRoleToml(role: Role, nativeRole: string): string {
  const responsibility = JSON.stringify(instructions[role]);
  return [
    `name = ${JSON.stringify(nativeRole)}`,
    `description = ${responsibility}`,
    `developer_instructions = ${responsibility}`,
  ].join('\n');
}
