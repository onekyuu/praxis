import { useEffect, useState } from 'react';
import type { Product } from '@/shop/ShopProvider';

type Lookup = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; available: number };

async function availability(sku: string): Promise<number> {
  const response = await fetch('/api/stock?sku=' + encodeURIComponent(sku), { cache: 'no-store' });
  if (!response.ok) throw new Error('查询失败');
  const result: unknown = await response.json();
  if (
    !result ||
    typeof result !== 'object' ||
    !('available' in result) ||
    typeof result.available !== 'number' ||
    !Number.isSafeInteger(result.available) ||
    result.available < 0
  )
    throw new Error('余量无效');
  return result.available;
}

export function StockLookup({ products }: { products: Product[] }) {
  const [sku, setSku] = useState(products[0].sku);
  const [lookup, setLookup] = useState<Lookup>({ state: 'loading' });
  useEffect(() => {
    availability(sku).then(
      (available) => setLookup({ state: 'ready', available }),
      () => setLookup({ state: 'failed' }),
    );
  }, [sku]);
  return (
    <section>
      <label>
        查询余量
        <select
          value={sku}
          onChange={(event) => {
            setLookup({ state: 'loading' });
            setSku(event.target.value);
          }}
        >
          {products.map((product) => (
            <option key={product.sku} value={product.sku}>
              {product.name}
            </option>
          ))}
        </select>
      </label>
      <p role="status">
        {lookup.state === 'loading' && '正在查询'}
        {lookup.state === 'failed' && '暂时查不到余量'}
        {lookup.state === 'ready' &&
          (lookup.available === 0 ? '无货' : '可取 ' + lookup.available + ' 件')}
      </p>
    </section>
  );
}
