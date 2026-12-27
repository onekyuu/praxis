import { ownerName, type PageProps } from '../../app/desk';
import { downloadCsv, Results } from '../../shared/ui/Results';

export function Visits({ desk, save }: PageProps) {
  const visits = [...desk.visits].sort((a, b) => a.time.localeCompare(b.time));
  return (
    <Results
      records={visits}
      label="搜索目的地"
      matches={(visit, query) => visit.place.includes(query)}
      render={(visit) => (
        <label>
          {visit.time} {visit.place} · {visit.notice ? '已通知' : '待通知'} · 负责人
          <select
            disabled={Boolean(visit.notice)}
            value={visit.owner}
            onChange={(event) => {
              const owner = Number(event.target.value);
              save(
                {
                  visits: desk.visits.map((item) =>
                    item.id === visit.id ? { ...item, owner } : item,
                  ),
                },
                '改派',
                visit.place,
              );
            }}
          >
            {desk.people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
      )}
      onExport={(items) =>
        downloadCsv(
          '行程.csv',
          ['时间', '目的地', '负责人'],
          items.map((visit) => [visit.time, visit.place, ownerName(desk, visit.owner)]),
        )
      }
    />
  );
}
