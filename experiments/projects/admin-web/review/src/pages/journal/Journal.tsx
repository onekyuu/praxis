import type { PageProps } from '../../app/desk';
import { downloadCsv, Results } from '../../shared/ui/Results';

export function Journal({ desk }: PageProps) {
  return (
    <Results
      records={desk.logs}
      label="搜索对象"
      matches={(log, query) => log.subject.includes(query)}
      render={(log) => (
        <span>
          {log.id} · {log.action} · {log.subject}
        </span>
      )}
      onExport={(items) =>
        downloadCsv(
          '日志.csv',
          ['序号', '动作', '对象'],
          items.map((log) => [String(log.id), log.action, log.subject]),
        )
      }
    />
  );
}
