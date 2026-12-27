import Link from 'next/link';
import type { ReactNode } from 'react';
import { catalog } from '@/shop/catalog';
import { ShopProvider } from '@/shop/ShopProvider';
import './globals.css';

const links = [
  { href: '/', label: '纸品' },
  { href: '/cart', label: '购物车' },
  { href: '/orders', label: '自提单' },
  { href: '/account', label: '账号' },
  { href: '/admin/products', label: '商品管理' },
];

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="mx-auto max-w-3xl space-y-6 p-5 text-slate-900">
        <nav className="flex flex-wrap gap-4" aria-label="主导航">
          {links.map(({ href, label }) => (
            <Link key={href} href={href}>
              {label}
            </Link>
          ))}
        </nav>
        <main className="space-y-4 break-words">
          <ShopProvider initialProducts={catalog}>{children}</ShopProvider>
        </main>
      </body>
    </html>
  );
}
