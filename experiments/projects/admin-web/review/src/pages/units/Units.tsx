import { useState } from 'react';
import { headcount, type PageProps } from '../../app/desk';

export function Units({ desk, save }: PageProps) {
  const [filter, setFilter] = useState('');
  const units = desk.departments.filter((unit) => !filter || unit.category === filter);
  const options = desk.categories.map((category) => <option key={category}>{category}</option>);
  return (
    <section>
      <label>
        按类别筛选
        <select value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="">全部</option>
          {options}
        </select>
      </label>
      {units.length === 0 && <p>没有匹配部门</p>}
      {units.map((unit) => (
        <p key={unit.id}>
          <label>
            {unit.name} · {headcount(desk, unit.id)} 人
            <select
              value={unit.category}
              onChange={(event) => {
                const category = event.target.value;
                save(
                  {
                    departments: desk.departments.map((item) =>
                      item.id === unit.id ? { ...item, category } : item,
                    ),
                  },
                  '调整分类',
                  unit.name,
                );
              }}
            >
              {options}
            </select>
          </label>
        </p>
      ))}
    </section>
  );
}
