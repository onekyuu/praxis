import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { Product } from '@/shop/ShopProvider';
import { yuan } from '@/shop/price';

type EditorProps = { product: Product; save: (product: Product) => void };
const maxPriceFen = 99999;

export function ProductEditor({ product, save }: EditorProps) {
  const [price, setPrice] = useState(String(product.priceFen));
  const [listed, setListed] = useState(product.listed);
  const priceFen = Number(price);
  const valid = /^\d+$/.test(price) && priceFen >= 1 && priceFen <= maxPriceFen;

  function cancel() {
    setPrice(String(product.priceFen));
    setListed(product.listed);
  }

  return (
    <form
      aria-label={`编辑${product.name}`}
      className="space-y-2 rounded-md border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        save({ ...product, priceFen, listed });
        setPrice(String(priceFen));
      }}
    >
      <h2 aria-live="polite">
        {product.name} · {yuan(product.priceFen)} · {product.listed ? '在售' : '下架'}
      </h2>
      <div className="flex flex-wrap items-end gap-3">
        <label>
          {product.name}单价（分）
          <input
            className="block"
            inputMode="numeric"
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            aria-invalid={!valid}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={listed}
            onChange={(event) => setListed(event.target.checked)}
          />{' '}
          在售
        </label>
        <button
          type="submit"
          className="rounded bg-teal-800 px-3 py-2 text-white"
          disabled={!valid}
        >
          保存
        </button>
        <Button variant="outline" onClick={cancel}>
          取消
        </Button>
      </div>
      {!valid && <p role="alert">单价须为 1 至 {maxPriceFen} 分的整数。</p>}
    </form>
  );
}
