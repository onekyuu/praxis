import { useState } from 'react';
import type { Person, Department } from '../../app/desk';

interface Props {
  person: Person;
  roles: string[];
  departments: Department[];
  onSave: (next: Person) => void;
}

export function PersonEditor({ person, roles, departments, onSave }: Props) {
  const [draft, setDraft] = useState(person);
  const name = draft.name.trim();
  const printable = name.length > 0 && Array.from(name).length <= 16 && !name.includes('|');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!printable) return;
        const next = { ...draft, name };
        onSave(next);
        setDraft(next);
      }}
    >
      <h2>人员</h2>
      <label>
        姓名
        <input
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
      </label>
      <label>
        所属部门
        <select
          value={draft.department}
          onChange={(event) => setDraft({ ...draft, department: Number(event.target.value) })}
        >
          {departments.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {unit.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        角色
        <select
          value={draft.role}
          onChange={(event) => setDraft({ ...draft, role: event.target.value })}
        >
          {roles.map((role) => (
            <option key={role}>{role}</option>
          ))}
        </select>
      </label>
      {!printable && <p role="alert">胸牌文字须为 1 至 16 个字符且不能包含 |</p>}
      <button disabled={!printable}>保存人员</button>
      <button type="button" onClick={() => setDraft(person)}>
        取消人员修改
      </button>
    </form>
  );
}
