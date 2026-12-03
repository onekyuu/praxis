import type { Key, ReactNode } from "react";

export type Column<T> = { label: string; render: (row: T) => ReactNode };

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  label,
  empty = "暂无符合条件的记录",
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => Key;
  label: string;
  empty?: string;
}) {
  return (
    <div className="table-scroll">
      <table aria-label={label}>
        <thead>
          <tr>
            {columns.map(({ label }) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map(({ label, render }) => (
                <td key={label}>{render(row)}</td>
              ))}
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td className="empty" colSpan={columns.length}>
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
