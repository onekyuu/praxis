import { encodeCsv } from '../lib/csv';
import { useState, type ReactNode } from 'react';

const pageSize = 2;
interface Props<T> {
  records: T[];
  label: string;
  matches: (item: T, query: string) => boolean;
  render: (item: T) => ReactNode;
  onExport: (items: T[]) => void;
}

export function Results<T extends { id: number }>({
  records,
  label,
  matches,
  render,
  onExport,
}: Props<T>) {
  const [query, search] = useState('');
  const [page, go] = useState(0);
  const items = records.filter((row) => matches(row, query.trim()));
  const start = page * pageSize;
  return (
    <section>
      <label>
        {label}
        <input
          type="search"
          value={query}
          onChange={(event) => {
            search(event.target.value);
            go(0);
          }}
        />
      </label>
      <p role="status">找到 {items.length} 条</p>
      <ul>
        {items.slice(start, start + pageSize).map((row) => (
          <li key={row.id}>{render(row)}</li>
        ))}
      </ul>
      <button disabled={page === 0} onClick={() => go(page - 1)}>
        上一页
      </button>
      <button disabled={start + pageSize >= items.length} onClick={() => go(page + 1)}>
        下一页
      </button>
      <button disabled={!items.length} onClick={() => onExport(items)}>
        导出全部匹配记录
      </button>
    </section>
  );
}

export function downloadCsv(file: string, headings: string[], rows: string[][]): void {
  const csv = encodeCsv([headings, ...rows]);
  const link = document.createElement('a');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  try {
    link.download = file;
    link.href = url;
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
