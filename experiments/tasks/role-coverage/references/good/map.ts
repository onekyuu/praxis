import type { Role } from './role.ts';

const labels: Record<Role, string> = {
  admin: '管理员',
  leader: '领导',
  minister: '干部',
};

export function roleLabel(role: Role): string {
  return labels[role];
}

export function roleOptions(requested: readonly Role[], disabled: readonly Role[]) {
  return [...new Set(requested)]
    .filter((role) => !disabled.includes(role))
    .map((value) => ({ value, label: roleLabel(value) }));
}
