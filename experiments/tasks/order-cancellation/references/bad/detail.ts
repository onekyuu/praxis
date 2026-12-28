import type { Order } from './order.ts';

export function showCancel(order: Order, nowMs: number): boolean {
  return order.status === 'pending' && !order.shipped;
}
