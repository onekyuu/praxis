import type { Role } from './role.ts';

export function roleLabel(role: Role): string {
  switch (role) {
    case 'admin':
      return '管理员';
    case 'leader':
      return '领导';
    case 'minister':
      return '干部';
  }
}

export function roleOptions(requested: readonly Role[], disabled: readonly Role[]) {
  return [...new Set(requested)]
    .filter((role) => !disabled.includes(role))
    .map((value) => ({ value, label: roleLabel(value) }));
}
