'use client';

import Link from 'next/link';
import { useShop } from '@/shop/ShopProvider';
import { totalFen, yuan } from '@/shop/price';
import { totalUnits } from '@/shop/quantity';

export default function Orders() {
  const { orders } = useShop();
  return (
    <>
      <h1>自提单</h1>
      {!orders.length && (
        <p>
          还没有订单，<Link href="/">挑选纸品</Link>。
        </p>
      )}
      {orders.map(({ number, customer, note, lines }) => (
        <article key={number} className="space-y-2 rounded-md border p-3">
          <h2>
            第 {number} 单 · {customer}
          </h2>
          <ul>
            {lines.map((line) => (
              <li key={line.sku}>
                {line.name} · {yuan(line.priceFen)} × {line.count}
              </li>
            ))}
          </ul>
          <p>
            合计 {yuan(totalFen(lines))} ·{' '}
            {totalUnits(lines) <= 5 && totalFen(lines) < 10000 ? '两小时后可取' : '次日可取'}
          </p>
          {note && <p>备注 {note}</p>}
        </article>
      ))}
    </>
  );
}
