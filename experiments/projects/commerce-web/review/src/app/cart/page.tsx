'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useShop } from '@/shop/ShopProvider';
import { itemLimit, totalUnits } from '@/shop/quantity';
import { totalFen, yuan } from '@/shop/price';

export default function Cart() {
  const { cart, customer, canOrder, placeOrder, changeCount } = useShop();
  const router = useRouter();
  const [note, setNote] = useState('');
  const [phase, setPhase] = useState<'ready' | 'checking' | 'short' | 'failed'>('ready');
  const request = useRef<AbortController | null>(null);
  const pending = phase === 'checking';
  const pickup = totalUnits(cart) <= 5 && totalFen(cart) < 10000 ? '两小时后可取' : '次日可取';
  useEffect(() => () => request.current?.abort(), []);
  async function submit() {
    if (!canOrder || pending) return;
    const controller = new AbortController();
    request.current = controller;
    setPhase('checking');
    try {
      const response = await fetch('/api/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cart.map(({ sku, count }) => ({ sku, count }))),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status !== 204) {
        setPhase(response.status === 409 ? 'short' : 'failed');
        return;
      }
    } catch {
      if (!controller.signal.aborted) setPhase('failed');
      return;
    }
    placeOrder(note);
    router.push('/orders');
  }
  if (!cart.length)
    return (
      <>
        <h1>购物车为空</h1>
        <Link href="/">挑选纸品</Link>
      </>
    );
  return (
    <>
      <h1>购物车</h1>
      {cart.map((line) => (
        <section key={line.sku} className="space-y-2 rounded-md border p-3">
          <h2>
            {line.name} × {line.count} · {yuan(line.priceFen * line.count)}
          </h2>
          {!line.listed && <p>商品已下架，请移除后再下单。</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              aria-label={`减一件${line.name}`}
              disabled={pending || !line.listed || line.count === 1}
              onClick={() => changeCount(line, line.count - 1)}
            >
              减一件
            </Button>
            <Button
              variant="outline"
              aria-label={`加一件${line.name}`}
              disabled={pending || !line.listed || line.count >= itemLimit}
              onClick={() => changeCount(line, line.count + 1)}
            >
              加一件
            </Button>
            <Button
              variant="outline"
              aria-label={`移除${line.name}`}
              disabled={pending}
              onClick={() => changeCount(line, 0)}
            >
              移除
            </Button>
          </div>
        </section>
      ))}
      <p aria-live="polite">
        合计 {yuan(totalFen(cart))} · 自提人 {customer} · {pickup}
      </p>
      <label>
        取货备注
        <input value={note} disabled={pending} onChange={(event) => setNote(event.target.value)} />
      </label>
      {phase === 'short' && <p role="alert">上次核对发现余量不足，请调整数量再试。</p>}
      {phase === 'failed' && <p role="alert">仓库确认失败，请重试。</p>}
      <Button disabled={!canOrder || pending} onClick={submit}>
        {pending ? '仓库核对中' : '提交自提单'}
      </Button>
    </>
  );
}
