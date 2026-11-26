import { createHash } from 'node:crypto';

import {
  changeRoleModel,
  isModelValue,
  isRecord,
  parseRoleModelChange,
  parseRoleModels,
  roles,
  type Role,
  type RoleModelChange,
  type RoleModelChoice,
} from './config.js';
import {
  configPath,
  readConfigFile,
  replaceConfigFile,
  withConfigLock,
  type ConfigTarget,
} from './files.js';

export interface NativeSeat {
  readonly role: Role;
  readonly seat: string;
  readonly nativeRole: string;
  readonly model?: string;
  readonly effort?: string;
}

export interface ModelCapability {
  readonly model: string;
  readonly effort?: string;
  readonly source: 'session-tool' | 'session-run';
}

export interface NativeEdit {
  readonly target: ConfigTarget;
  readonly before: string | null;
  readonly after: string | null;
  readonly fields: readonly FieldChange[];
}

type FieldValue = string | number;

interface FieldChange {
  readonly name: string;
  readonly before: FieldValue | null;
  readonly after: FieldValue | null;
}

export function describeFields(
  before: Record<string, FieldValue | undefined>,
  after: Record<string, FieldValue | undefined>,
): FieldChange[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((name) => before[name] !== after[name])
    .map((name) => ({ name, before: before[name] ?? null, after: after[name] ?? null }));
}

export interface RoleModelAdapter {
  readonly agentsDirectory?: string;
  readonly confirmationContext?: Readonly<Record<string, string | readonly string[] | undefined>>;
  roleName(role: Role, seat: string): string;
  inventory(): Promise<readonly NativeSeat[]>;
  plan(
    change: RoleModelChange,
    previous: RoleModelChoice | undefined,
    capabilities: readonly ModelCapability[],
  ): Promise<NativeEdit | null>;
}

interface Options {
  readonly homeDirectory: string;
  readonly adapters: Readonly<Record<string, RoleModelAdapter>>;
  readonly replace?: typeof replaceConfigFile;
}

export interface RoleModelSeat extends NativeSeat {
  readonly state: 'matched' | 'native-only' | 'drift' | 'missing';
  readonly nativeModel?: string;
  readonly nativeEffort?: string;
}

export interface RoleModelPreview {
  readonly client: string;
  readonly digest: string;
  readonly status: 'preview' | 'unchanged';
  readonly files: readonly {
    path: string;
    operation: 'create' | 'update' | 'remove';
    fields: readonly FieldChange[];
  }[];
}

function readRequest(value: unknown) {
  if (
    !isRecord(value) ||
    !Array.isArray(value.changes) ||
    value.changes.length === 0 ||
    !Array.isArray(value.capabilities)
  ) {
    throw new Error('Expected role model changes and session capability evidence.');
  }
  const changes = value.changes.map(parseRoleModelChange);
  if (new Set(changes.map(({ role, seat }) => `${role}/${seat}`)).size !== changes.length) {
    throw new Error('A role seat can only be changed once per preview.');
  }
  const capabilities = value.capabilities.map((entry: unknown): ModelCapability => {
    if (
      !isRecord(entry) ||
      !isModelValue(entry.model) ||
      (entry.effort !== undefined && !isModelValue(entry.effort)) ||
      (entry.source !== 'session-tool' && entry.source !== 'session-run')
    ) {
      throw new Error('Invalid session capability evidence.');
    }
    const { model, effort, source } = entry;
    return effort === undefined ? { model, source } : { model, effort, source };
  });
  return { changes, capabilities };
}

function seatKey({ role, seat }: Pick<NativeSeat, 'role' | 'seat'>): string {
  return `${role}/${seat}`;
}

export function createRoleModelOperations(options: Options) {
  const target: ConfigTarget = {
    root: options.homeDirectory,
    segments: ['.local', 'share', 'praxis', 'role-models.json'],
  };
  const replace = options.replace ?? replaceConfigFile;

  function adapterFor(client: string): RoleModelAdapter {
    if (!Object.hasOwn(options.adapters, client))
      throw new Error(`Unsupported role model client: ${client}`);
    return options.adapters[client];
  }

  async function prepare(client: string, request: unknown) {
    const adapter = adapterFor(client);
    const { changes, capabilities } = readRequest(request);
    const before = await readConfigFile(target);
    const config = parseRoleModels(before);
    let next = config;
    const edits: NativeEdit[] = [];
    const fields: FieldChange[] = [];
    for (const change of changes) {
      const { role, seat, model, effort } = change;
      const previous = config.clients[client]?.[role]?.find((choice) => choice.seat === seat);
      const edit = await adapter.plan(change, previous, capabilities);
      if (edit) edits.push(edit);
      next = changeRoleModel(next, client, change);
      const path = `clients.${client}.${role}.${seat}`;
      fields.push(
        ...describeFields(
          { [`${path}.model`]: previous?.model, [`${path}.effort`]: previous?.effort },
          { [`${path}.model`]: model ?? undefined, [`${path}.effort`]: effort },
        ),
      );
    }
    if (before === null && next !== config) {
      fields.unshift({ name: 'version', before: null, after: next.version });
    }
    edits.push({
      target,
      before,
      after: next === config ? before : `${JSON.stringify(next, null, 2)}\n`,
      fields,
    });
    const states = edits.map(({ target: file, before: original, after }) => ({
      path: configPath(file),
      before: original,
      after,
    }));
    if (new Set(states.map(({ path }) => path)).size !== states.length) {
      throw new Error('Role choices would update the same configuration file.');
    }
    const writes = edits.filter((edit) => edit.before !== edit.after);
    const files: RoleModelPreview['files'] = writes.map(({ target, before, after, fields }) => ({
      path: configPath(target),
      operation: before === null ? 'create' : after === null ? 'remove' : 'update',
      fields,
    }));
    const digest = createHash('sha256')
      .update(JSON.stringify({ client, context: adapter.confirmationContext, states }))
      .digest('hex');
    const preview: RoleModelPreview = {
      client,
      digest,
      status: files.length ? 'preview' : 'unchanged',
      files,
    };
    return { preview, edits: writes };
  }

  return {
    async inspect(
      client: string,
    ): Promise<{ client: string; path: string; agentsDirectory?: string; seats: RoleModelSeat[] }> {
      const adapter = adapterFor(client);
      const config = parseRoleModels(await readConfigFile(target));
      const current = new Map((await adapter.inventory()).map((seat) => [seatKey(seat), seat]));
      const seats: RoleModelSeat[] = [];
      for (const role of roles) {
        for (const choice of config.clients[client]?.[role] ?? []) {
          const key = seatKey({ role, seat: choice.seat });
          const native = current.get(key);
          current.delete(key);
          const nativeRole = native?.nativeRole ?? adapter.roleName(role, choice.seat);
          const status = !native
            ? 'missing'
            : native.model === choice.model &&
                (choice.effort === undefined || native.effort === choice.effort)
              ? 'matched'
              : 'drift';
          seats.push({
            role,
            ...choice,
            nativeRole,
            state: status,
            ...(native?.model !== undefined && native.model !== choice.model
              ? { nativeModel: native.model }
              : {}),
            ...(native?.effort !== undefined && native.effort !== choice.effort
              ? { nativeEffort: native.effort }
              : {}),
          });
        }
      }
      for (const seat of current.values()) seats.push({ ...seat, state: 'native-only' });
      return {
        client,
        path: configPath(target),
        ...(adapter.agentsDirectory && { agentsDirectory: adapter.agentsDirectory }),
        seats,
      };
    },
    async preview(client: string, request: unknown): Promise<RoleModelPreview> {
      return (await prepare(client, request)).preview;
    },
    async apply(
      client: string,
      request: unknown,
    ): Promise<{ client: string; status: 'applied' | 'unchanged' }> {
      if (!isRecord(request) || typeof request.digest !== 'string') {
        throw new Error('Confirm the configuration preview and supply its digest to apply.');
      }
      const requirePreview = (preview: RoleModelPreview) => {
        if (preview.digest !== request.digest) {
          throw new Error(
            'Configuration changed since preview. Review a new preview before applying.',
          );
        }
      };
      const initial = await prepare(client, request);
      requirePreview(initial.preview);
      if (initial.edits.length === 0) return { client, status: 'unchanged' };

      return withConfigLock(target, async () => {
        const { preview, edits } = await prepare(client, request);
        requirePreview(preview);
        const written: NativeEdit[] = [];
        try {
          for (const edit of edits) {
            await replace(edit.target, edit.before, edit.after);
            written.push(edit);
          }
        } catch (error) {
          const unresolved: string[] = [];
          for (const edit of written.reverse()) {
            try {
              await replace(edit.target, edit.after, edit.before);
            } catch {
              unresolved.push(configPath(edit.target));
            }
          }
          if (unresolved.length > 0) {
            throw new Error(
              `Incomplete configuration. Review a new preview for ${unresolved.join(', ')}.`,
              { cause: error },
            );
          }
          throw error;
        }
        return { client, status: 'applied' };
      });
    },
  };
}
