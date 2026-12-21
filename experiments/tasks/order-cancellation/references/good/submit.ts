import type { Order } from './order.ts';
import { eligible } from './policy.ts';

export function cancelOrder(order: Order, nowMs: number): boolean {
  if (!eligible(order, nowMs)) return false;
  order.status = 'cancelled';
  return true;
}
