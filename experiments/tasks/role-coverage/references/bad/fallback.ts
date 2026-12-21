import type { Role } from './role.ts';

export function roleLabel(role: Role): string {
  if (role === 'admin') return '管理员';
  if (role === 'leader') return '领导';
  return '干部';
}

export function roleOptions(requested: readonly Role[], disabled: readonly Role[]) {
  return [...new Set(requested)]
    .filter((role) => !disabled.includes(role))
    .map((value) => ({ value, label: roleLabel(value) }));
}
