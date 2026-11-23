import { quote } from '../quote.mjs';

export function warehouseCsv(lines) {
  const { total, count, empty } = quote(lines);
  return `total_cents,count,empty\r\n${total},${count},${empty}\r\n`;
}
