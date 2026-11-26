export const roles = ['implement', 'investigate', 'design', 'review'] as const;
export type Role = (typeof roles)[number];

export interface RoleModelChoice {
  readonly seat: string;
  readonly model: string;
  readonly effort?: string;
}

export interface RoleModelChange {
  readonly role: Role;
  readonly seat: string;
  readonly model: string | null;
  readonly effort?: string;
}

export type RolePreferences = Partial<Record<Role, readonly RoleModelChoice[]>>;

export interface RoleModels {
  readonly version: 1;
  readonly clients: Readonly<Record<string, RolePreferences>>;
}

const key = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isModelValue(value: unknown): value is string {
  return typeof value === 'string' && /^[^\s\p{Cc}]+$/u.test(value);
}

function isRole(value: unknown): value is Role {
  return roles.some((role) => role === value);
}

export function validSeat(role: Role, seat: unknown): seat is string {
  return (
    typeof seat === 'string' &&
    key.test(seat) &&
    (role === 'design' || role === 'review' || seat === 'primary')
  );
}

function onlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every((name) => keys.includes(name));
}

export function parseRoleModelChange(value: unknown): RoleModelChange {
  if (
    !isRecord(value) ||
    !onlyKeys(value, ['role', 'seat', 'model', 'effort']) ||
    !isRole(value.role) ||
    !validSeat(value.role, value.seat) ||
    !(value.model === null || isModelValue(value.model)) ||
    (value.effort !== undefined && (!isModelValue(value.effort) || value.model === null))
  ) {
    throw new Error('Invalid role model change.');
  }
  const { role, seat, model, effort } = value;
  return effort === undefined ? { role, seat, model } : { role, seat, model, effort };
}

function parsePreferences(value: unknown): RolePreferences {
  if (!isRecord(value) || !onlyKeys(value, roles)) {
    throw new Error('Invalid client role preferences.');
  }
  const preferences: RolePreferences = {};
  for (const role of roles) {
    if (!Object.hasOwn(value, role)) continue;
    const seats = value[role];
    if (!Array.isArray(seats)) throw new Error(`Invalid preferences for ${role}.`);
    const choices = seats.map((entry: unknown): RoleModelChoice => {
      if (!isRecord(entry) || !onlyKeys(entry, ['seat', 'model', 'effort'])) {
        throw new Error(`Invalid preferences for ${role}.`);
      }
      const { seat, model, effort } = parseRoleModelChange({ ...entry, role });
      if (model === null) throw new Error(`Invalid model for ${role}.`);
      return effort === undefined ? { seat, model } : { seat, model, effort };
    });
    if (new Set(choices.map(({ seat }) => seat)).size !== choices.length) {
      throw new Error(`Duplicate seat for ${role}.`);
    }
    preferences[role] = choices;
  }
  return preferences;
}

export function parseRoleModels(text: string | null): RoleModels {
  if (text === null) return { version: 1, clients: {} };
  const value: unknown = JSON.parse(text);
  if (!isRecord(value) || value.version !== 1) {
    throw new Error('Unsupported role model configuration version.');
  }
  if (!onlyKeys(value, ['version', 'clients']) || !isRecord(value.clients)) {
    throw new Error('Invalid role model configuration.');
  }
  const clients = Object.fromEntries(
    Object.entries(value.clients).map(([client, preferences]) => {
      if (!key.test(client)) throw new Error(`Invalid role model client: ${client}.`);
      return [client, parsePreferences(preferences)];
    }),
  );
  return { version: 1, clients };
}

export function changeRoleModel(
  current: RoleModels,
  client: string,
  change: RoleModelChange,
): RoleModels {
  const { role, seat, model, effort } = parseRoleModelChange(change);
  if (!key.test(client)) throw new Error(`Invalid role model client: ${client}.`);
  const preferences = Object.hasOwn(current.clients, client) ? current.clients[client] : {};
  const choices = [...(preferences[role] ?? [])];
  const index = choices.findIndex((choice) => choice.seat === seat);
  if (model === null) {
    if (index === -1) return current;
    choices.splice(index, 1);
  } else {
    const previous = choices[index];
    if (previous?.model === model && previous.effort === effort) return current;
    const choice = effort === undefined ? { seat, model } : { seat, model, effort };
    if (index === -1) choices.push(choice);
    else choices[index] = choice;
  }
  const changed = { ...preferences, [role]: choices };
  if (choices.length === 0) delete changed[role];
  const clients = { ...current.clients, [client]: changed };
  if (Object.keys(changed).length === 0) delete clients[client];
  return { version: 1, clients };
}

export function nativeRoleName(role: Role, seat: string): string {
  if (!roles.includes(role) || !validSeat(role, seat)) throw new Error('Invalid role seat.');
  return seat === 'primary' ? `praxis-${role}` : `praxis-${role}-${seat}`;
}

export function seatForNativeRole(nativeRole: string): { role: Role; seat: string } | undefined {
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

export function seatPriority(seat: string): number {
  if (seat === 'primary') return 0;
  if (seat === 'alternate') return 1;
  return 2;
}
