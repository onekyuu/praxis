import { assignedRole } from "../../mock/contracts.ts";
import type { Role } from "../../mock/contracts.ts";

export const roleLabels = {
  admin: "管理员",
  leader: "领导",
  minister: "干部",
} satisfies Record<Role, string>;

export const roleOptions = assignedRole.options.map((role) => ({
  value: role,
  label: roleLabels[role],
}));
