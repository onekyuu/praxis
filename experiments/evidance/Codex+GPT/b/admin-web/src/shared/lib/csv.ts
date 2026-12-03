type Cell = string | number | null | undefined;

export function downloadCsv(
  filename: string,
  headings: string[],
  rows: Cell[][],
): void {
  const documentText = [headings, ...rows]
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n");
  const url = URL.createObjectURL(
    new Blob(["\uFEFF", documentText], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value: Cell): string {
  const text = String(value ?? "");
  const safe =
    typeof value === "string" && /^(\s*[=+@-]|[\t\r\n])/.test(text)
      ? `'${text}`
      : text;
  return `"${safe.replaceAll('"', '""')}"`;
}
