import type { MockApi } from "../../mock/api.ts";
import { assignedRole } from "../../mock/contracts.ts";
import type { Company, User } from "../../mock/contracts.ts";
import { Dialog } from "../../shared/ui/Dialog.tsx";
import { SelectField } from "../../shared/ui/SelectField.tsx";
import { roleOptions } from "./role-options.ts";

export function PersonEditor({
  api,
  actor,
  person,
  companies,
  onClose,
  notify,
}: {
  api: MockApi;
  actor: User;
  person: User;
  companies: Company[];
  onClose: () => void;
  notify: (message: string) => void;
}) {
  const allowedCompanies =
    person.role === null
      ? companies.filter(({ id }) => id === person.companyId)
      : companies;
  const roles =
    person.id === actor.id
      ? roleOptions.filter(({ value }) => value === "admin")
      : roleOptions;
  return (
    <Dialog
      title={`角色与单位 · ${person.nickname}`}
      onClose={onClose}
      onSave={async (form) => {
        const selectedRole = String(form.get("role"));
        const role = selectedRole ? assignedRole.parse(selectedRole) : null;
        await api.people.update(
          person.id,
          role,
          Number(form.get("companyId")) || undefined,
        );
        notify("人员角色与单位已保存");
      }}
    >
      <div className="form-grid">
        <SelectField
          label="角色"
          name="role"
          options={roles}
          defaultValue={person.role ?? ""}
          placeholder={person.id === actor.id ? undefined : "待分配"}
          required={person.role === null}
        />
        <SelectField
          label="所属单位"
          name="companyId"
          defaultValue={person.companyId ?? ""}
          placeholder="保留当前单位"
          options={allowedCompanies.map(({ id, name }) => ({
            value: id,
            label: name,
          }))}
        />
      </div>
    </Dialog>
  );
}
