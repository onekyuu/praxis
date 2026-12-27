import type { PageProps } from '../../app/desk';
import './dashboard.css';

export function Dashboard({ desk }: PageProps) {
  return (
    <section>
      <p className="day-totals">
        走访 {desk.visits.length} · 已通知 {desk.visits.filter((visit) => visit.notice).length} ·
        人员 {desk.people.length}
      </p>
      <ul>
        {desk.departments.map((unit) => (
          <li key={unit.id}>
            {unit.name} · {desk.totals[unit.id]} 人
          </li>
        ))}
      </ul>
    </section>
  );
}
