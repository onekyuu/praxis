import type { Role } from './role.ts';

export function roleLabel(role: Role): string {
  throw new Error('尚未实现');
}

export function roleOptions(
  requested: readonly Role[],
  disabled: readonly Role[],
): { value: Role; label: string }[] {
  throw new Error('尚未实现');
}
