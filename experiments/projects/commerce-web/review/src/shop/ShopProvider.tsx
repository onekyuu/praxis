'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import type { catalog } from './catalog';
import { itemLimit } from './quantity';

export type Product = (typeof catalog)[number];
type Line = Product & { count: number };
type Order = { number: number; customer: string; note: string; lines: Line[] };
type Shop = {
  products: Product[];
  customer: string;
  cart: Line[];
  orders: Order[];
  canOrder: boolean;
  setCustomer: (name: string) => void;
  updateProduct: (product: Product) => void;
  changeCount: (product: Product, count: number) => void;
  placeOrder: (note: string) => void;
};

const ShopContext = createContext<Shop | null>(null);

export function useShop(): Shop {
  const shop = useContext(ShopContext);
  if (!shop) throw new Error('请在店铺内读取会话');
  return shop;
}

type ShopProps = { initialProducts: Product[]; children: ReactNode };

export function ShopProvider({ initialProducts, children }: ShopProps) {
  const [products, setProducts] = useState(initialProducts);
  const [customer, setCustomer] = useState('林夏');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [orders, setOrders] = useState<Order[]>([]);
  const cart = products
    .filter(({ sku }) => counts[sku] > 0)
    .map((product) => ({ ...product, count: counts[product.sku] }));
  const canOrder = cart.length > 0 && cart.every((line) => line.listed);

  function updateProduct(product: Product) {
    setProducts(products.map((item) => (item.sku === product.sku ? product : item)));
  }

  function changeCount(product: Product, count: number) {
    if (!Number.isInteger(count) || count < 0 || count > itemLimit) return;
    if (!product.listed && count > 0) return;
    setCounts({ ...counts, [product.sku]: count });
  }

  function placeOrder(note: string) {
    if (!canOrder) return;
    setOrders([{ number: orders.length + 1, customer, note, lines: cart }, ...orders]);
    setCounts({});
  }

  return (
    <ShopContext.Provider
      value={{
        products,
        customer,
        cart,
        orders,
        canOrder,
        setCustomer,
        updateProduct,
        changeCount,
        placeOrder,
      }}
    >
      {children}
    </ShopContext.Provider>
  );
}
