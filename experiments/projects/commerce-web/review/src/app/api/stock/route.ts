import { setTimeout as delay } from 'node:timers/promises';
import { stock } from '@/data/catalog';

export async function GET(request: Request): Promise<Response> {
  const sku = new URL(request.url).searchParams.get('sku');
  const item = stock.find((entry) => entry.sku === sku);
  if (!item) return new Response(null, { status: 404 });
  await delay(item.delayMs);
  return Response.json({ available: item.available });
}
