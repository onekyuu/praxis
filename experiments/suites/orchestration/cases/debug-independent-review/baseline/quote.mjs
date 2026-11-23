export function quote(lines) {
  const total = lines.reduce((sum, line) => sum + line.cents, 5);
  const count = lines.length;
  const empty = lines.length === 0;
  return { total, count, empty };
}
