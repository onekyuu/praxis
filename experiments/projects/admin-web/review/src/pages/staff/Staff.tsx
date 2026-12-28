import { useState } from 'react';
import type { Department, PageProps } from '../../app/desk';
import { PersonEditor } from './PersonEditor';

export function Staff({ desk, save }: PageProps) {
  const [personId, selectPerson] = useState(desk.people[0]?.id);
  const [unitId, selectUnit] = useState(desk.departments[0]?.id);
  const person = desk.people.find((item) => item.id === personId);
  const unit = desk.departments.find((item) => item.id === unitId);
  return (
    <section>
      <ul>
        {desk.people.map((item) => (
          <li key={item.id}>
            <button aria-pressed={item === person} onClick={() => selectPerson(item.id)}>
              {item.name}
            </button>
            {desk.departments.find((department) => department.id === item.department)?.name} ·{' '}
            {item.role}
          </li>
        ))}
      </ul>
      <label>
        要改名的部门
        <select value={unitId} onChange={(event) => selectUnit(Number(event.target.value))}>
          {desk.departments.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <div className="staff-forms">
        {person && (
          <PersonEditor
            key={person.id}
            person={person}
            roles={desk.roles}
            departments={desk.departments}
            onSave={(next) =>
              save(
                { people: desk.people.map((item) => (item.id === next.id ? next : item)) },
                '保存人员',
                next.name,
              )
            }
          />
        )}
        {unit && (
          <DepartmentEditor
            key={unit.id}
            unit={unit}
            departments={desk.departments}
            onSave={(next) =>
              save(
                {
                  departments: desk.departments.map((item) => (item.id === next.id ? next : item)),
                },
                '部门改名',
                next.name,
              )
            }
          />
        )}
      </div>
    </section>
  );
}

interface DepartmentProps {
  unit: Department;
  departments: Department[];
  onSave: (next: Department) => void;
}

function DepartmentEditor({ unit, departments, onSave }: DepartmentProps) {
  const [draft, setDraft] = useState(unit.name);
  const name = draft.trim();
  const printable = name.length > 0 && Array.from(name).length <= 16 && !name.includes('|');
  const duplicate = departments.some((other) => other.id !== unit.id && other.name === name);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!printable || duplicate) return;
        onSave({ ...unit, name });
        setDraft(name);
      }}
    >
      <h2>部门</h2>
      <label>
        部门名
        <input value={draft} onChange={(event) => setDraft(event.target.value)} />
      </label>
      {!printable && <p role="alert">胸牌文字须为 1 至 16 个字符且不能包含 |</p>}
      {duplicate && <p role="alert">部门名已存在</p>}
      <button disabled={!printable || duplicate}>保存部门</button>
      <button type="button" onClick={() => setDraft(unit.name)}>
        取消部门修改
      </button>
    </form>
  );
}
