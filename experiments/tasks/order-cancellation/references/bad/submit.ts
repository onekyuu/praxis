import type { Order } from './order.ts';

export function cancelOrder(order: Order, nowMs: number): boolean {
  if (order.status !== 'pending' || order.shipped) return false;
  order.status = 'cancelled';
  return true;
}
