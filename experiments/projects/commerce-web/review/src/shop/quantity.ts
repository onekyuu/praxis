export const itemLimit = 9;

export function totalUnits(lines: { count: number }[]): number {
  return lines.reduce((sum, line) => sum + line.count, 0);
}
