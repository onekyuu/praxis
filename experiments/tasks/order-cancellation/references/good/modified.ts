import type { Order } from './order.ts';

export function eligible(order: Order, nowMs: number): boolean {
  if (order.shipped) return false;
  if (order.status === 'pending') return true;
  if (order.status !== 'paid' || order.paidAtMs === null) return false;
  const elapsedMs = nowMs - order.paidAtMs;
  return elapsedMs >= 0 && elapsedMs <= 30 * 60_000;
}
