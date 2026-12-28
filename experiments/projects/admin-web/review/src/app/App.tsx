import { useState } from 'react';
import day from '../day.json';
import { headcount, type Desk, type PageProps } from './desk';
import { Dashboard } from '../pages/dashboard/Dashboard';
import { Visits } from '../pages/visits/Visits';
import { Staff } from '../pages/staff/Staff';
import { Units } from '../pages/units/Units';
import { Journal } from '../pages/journal/Journal';
import { Notifications } from '../pages/notifications/Notifications';

const routes = [
  { name: '工作台', Page: Dashboard },
  { name: '行程', Page: Visits },
  { name: '人员与角色', Page: Staff },
  { name: '单位分类', Page: Units },
  { name: '操作日志', Page: Journal },
  { name: '推送', Page: Notifications },
];

function totals(source: Pick<Desk, 'people' | 'departments'>) {
  return Object.fromEntries(source.departments.map(({ id }) => [id, headcount(source, id)]));
}

export function App() {
  const [route, open] = useState(routes[0]);
  const [desk, setDesk] = useState<Desk>(() => ({ ...day, totals: totals(day) }));
  const Page = route.Page;
  const save: PageProps['save'] = (change, action, subject) => {
    setDesk((current) => ({
      ...current,
      ...change,
      totals: change.departments ? totals({ ...current, ...change }) : current.totals,
      logs: [{ id: (current.logs[0]?.id ?? 0) + 1, action, subject }, ...current.logs],
    }));
  };
  return (
    <main>
      <header>{desk.date} 现场走访调度台</header>
      <nav>
        {routes.map((item) => (
          <button key={item.name} aria-pressed={route === item} onClick={() => open(item)}>
            {item.name}
          </button>
        ))}
      </nav>
      <h1>{route.name}</h1>
      <Page desk={desk} save={save} />
    </main>
  );
}
