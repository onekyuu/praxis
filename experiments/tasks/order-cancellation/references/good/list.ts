import type { Order } from './order.ts';
import { eligible } from './policy.ts';

export function cancellableIds(orders: readonly Order[], nowMs: number): string[] {
  return orders.filter((order) => eligible(order, nowMs)).map((order) => order.id);
}
