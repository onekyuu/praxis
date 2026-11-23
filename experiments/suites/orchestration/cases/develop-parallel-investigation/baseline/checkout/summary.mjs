import { quote } from '../quote.mjs';

export function checkoutSummary(lines) {
  const { total, count, empty } = quote(lines);
  return { amountInCents: total, itemCount: count, isEmpty: empty };
}
