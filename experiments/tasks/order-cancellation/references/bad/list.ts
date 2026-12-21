import type { Order } from './order.ts';

export function cancellableIds(orders: readonly Order[], nowMs: number): string[] {
  return orders
    .filter((order) => order.status === 'pending' && !order.shipped)
    .map((order) => order.id);
}
