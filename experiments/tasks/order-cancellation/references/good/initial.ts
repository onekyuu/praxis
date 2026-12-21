import type { Order } from './order.ts';

export function eligible(order: Order, nowMs: number): boolean {
  return !order.shipped && order.status === 'pending';
}
