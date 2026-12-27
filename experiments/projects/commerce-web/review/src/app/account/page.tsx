'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useShop } from '@/shop/ShopProvider';

const maxNameLength = 20;

export default function Account() {
  const { customer, setCustomer } = useShop();
  const [draft, setDraft] = useState(customer);
  const name = draft.trim();
  const valid = name.length > 0 && Array.from(name).length <= maxNameLength;
  return (
    <>
      <h1>账号</h1>
      <p aria-live="polite">当前自提人 {customer}</p>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) return;
          setCustomer(name);
          setDraft(name);
        }}
      >
        <label>
          自提人姓名
          <input
            className="block"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-invalid={!valid}
          />
        </label>
        <Button type="submit" disabled={!valid}>
          保存
        </Button>
        <Button variant="outline" onClick={() => setDraft(customer)}>
          取消
        </Button>
      </form>
      {!valid && <p role="alert">请填写 1 至 {maxNameLength} 个字符。</p>}
    </>
  );
}
