import { stock } from '@/data/catalog';

export const catalog = stock.map(({ sku, name, size, priceFen, listed }) => ({
  sku,
  name,
  size,
  priceFen,
  listed,
}));
