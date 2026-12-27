const fenPerYuan = 100;

export function yuan(fen: number): string {
  return '¥' + (fen / fenPerYuan).toFixed(2);
}

export function totalFen(lines: { priceFen: number; count: number }[]): number {
  return lines.reduce((sum, line) => sum + line.priceFen * line.count, 0);
}
