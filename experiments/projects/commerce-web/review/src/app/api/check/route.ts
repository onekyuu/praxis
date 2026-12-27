import { stock } from '@/data/catalog';
import { itemLimit } from '@/shop/quantity';

type Pick = { sku: string; count: number };

function isPick(value: unknown): value is Pick {
  if (
    !value ||
    typeof value !== 'object' ||
    !('sku' in value) ||
    typeof value.sku !== 'string' ||
    !('count' in value)
  )
    return false;
  if (typeof value.count !== 'number' && typeof value.count !== 'string') return false;
  const count = Number(value.count);
  return Number.isInteger(count) && count >= 1 && count <= itemLimit;
}

export async function POST(request: Request): Promise<Response> {
  const lines: unknown = await request.json().catch(() => null);
  if (!Array.isArray(lines) || !lines.length || !lines.every(isPick))
    return new Response(null, { status: 400 });
  const seen = new Set<string>();
  let shortage = false;
  for (const line of lines) {
    const item = stock.find((entry) => entry.sku === line.sku);
    if (!item || seen.has(line.sku)) return new Response(null, { status: 400 });
    seen.add(line.sku);
    if (line.count > item.available) shortage = true;
  }
  return new Response(null, { status: shortage ? 409 : 204 });
}
