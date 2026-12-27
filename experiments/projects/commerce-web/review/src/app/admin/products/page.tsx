'use client';

import { useShop } from '@/shop/ShopProvider';
import { ProductEditor } from './_components/ProductEditor';

export default function ManageProducts() {
  const { products, updateProduct } = useShop();
  return (
    <>
      <h1>商品管理</h1>
      {products.map((product) => (
        <ProductEditor key={product.sku} product={product} save={updateProduct} />
      ))}
    </>
  );
}
