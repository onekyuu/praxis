'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useShop } from '@/shop/ShopProvider';
import { itemLimit } from '@/shop/quantity';
import { yuan } from '@/shop/price';

export function ProductDetails({ sku }: { sku: string }) {
  const { products, cart, changeCount } = useShop();
  const product = products.find((item) => item.sku === sku);
  if (!product) return <p>找不到商品</p>;
  const count = cart.find((item) => item.sku === sku)?.count ?? 0;
  return (
    <>
      <h1>{product.name}</h1>
      <p>
        {product.size} · {yuan(product.priceFen)}
      </p>
      <p aria-live="polite">
        购物车中已有 {count} 件，限购 {itemLimit} 件
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={!product.listed || count >= itemLimit}
          onClick={() => changeCount(product, count + 1)}
        >
          {product.listed ? '加入购物车' : '已下架'}
        </Button>
        <Link href="/">返回商品列表</Link>
      </div>
    </>
  );
}
