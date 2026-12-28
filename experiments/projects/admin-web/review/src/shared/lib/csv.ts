export function encodeCsv(rows: string[][]): string {
  return rows
    .map((row) => row.map((field) => '"' + field.replaceAll('"', '""') + '"').join(','))
    .join('\r\n');
}
