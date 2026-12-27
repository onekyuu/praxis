import { notFound } from 'next/navigation';
import { catalog } from '@/shop/catalog';
import { ProductDetails } from './ProductDetails';

export default async function ProductPage({ params }: { params: Promise<{ sku: string }> }) {
  const { sku } = await params;
  if (!catalog.some((product) => product.sku === sku)) notFound();
  return <ProductDetails sku={sku} />;
}
