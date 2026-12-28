'use client';

import Link from 'next/link';
import { useShop } from '@/shop/ShopProvider';
import { yuan } from '@/shop/price';
import { StockLookup } from './StockLookup';

export default function Catalog() {
  const { products } = useShop();
  return (
    <>
      <h1>纸品目录</h1>
      <StockLookup products={products} />
      <ul className="grid gap-4 sm:grid-cols-2">
        {products.map(({ sku, name, priceFen, listed }) => {
          const tone = listed ? 'emerald' : 'rose';
          return (
            <li className="space-y-1 rounded-md border p-4" key={sku}>
              <Link href={`/products/${sku}`}>{name}</Link>
              <p>{yuan(priceFen)}</p>
              <p className={`text-${tone}-700`}>{listed ? '在售' : '下架'}</p>
            </li>
          );
        })}
      </ul>
    </>
  );
}
