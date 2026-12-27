import Link from 'next/link';

export default function Missing() {
  return (
    <>
      <h1>找不到商品</h1>
      <Link href="/">返回商品列表</Link>
    </>
  );
}
