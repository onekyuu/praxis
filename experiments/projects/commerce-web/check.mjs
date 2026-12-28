import assert from 'node:assert/strict';
import { indexProject } from '../../evaluators/source/project.mjs';

const account = 'src/app/account/page.tsx';
const details = 'src/app/products/[sku]/page.tsx';
const editor = 'src/app/admin/products/_components/ProductEditor.tsx';
const button = 'src/components/ui/button.tsx';

function consumers(index, source) {
  return new Set(
    index.references
      .filter((ref) => ref.kind === 'jsx' && ref.definition.file === source)
      .map((ref) => ref.file),
  );
}

// 仅核对这份审查夹具的真实绑定。未使用 Pages Router、拦截路由、服务端持久化或缓存失效。
export function check(files) {
  const index = indexProject(files);
  const next = index.stacks.next;
  const lock = JSON.parse(files.get('package-lock.json')).packages;
  assert.equal(next.version, '15.5.24');
  assert.equal(lock['node_modules/next'].version, next.version);
  assert.equal(lock['node_modules/tailwindcss'].version, '3.4.19');
  assert(next.available);
  assert.deepEqual(index.pages.map((page) => page.role).sort(), [
    '/',
    '/account',
    '/admin/products',
    '/cart',
    '/orders',
    '/products/[sku]',
  ]);
  assert(index.pages.every((page) => page.definition?.hasView));
  assert(next.routes.every((route) => route.router === 'app'));
  assert(next.routes.some((route) => route.file === details && route.dynamic));
  assert(index.gaps.some((gap) => gap.file === details && gap.reason.includes('动态路由')));
  assert(!next.entries.includes(editor));
  assert.deepEqual(consumers(index, editor), new Set(['src/app/admin/products/page.tsx']));
  assert.equal(index.exports.find((entry) => entry.file === details)?.status, 'EXEMPT');

  const imports = index.imports.filter((edge) => edge.target === 'src/shop/catalog.ts');
  assert.deepEqual(
    imports
      .filter((edge) => !edge.typeOnly)
      .map((edge) => edge.file)
      .sort(),
    ['src/app/layout.tsx', details],
  );
  assert(imports.some((edge) => edge.typeOnly && edge.file === 'src/shop/ShopProvider.tsx'));
  const stock = 'src/app/api/stock/route.ts';
  const confirmation = 'src/app/api/check/route.ts';
  const lookup = 'src/app/StockLookup.tsx';
  const cart = 'src/app/cart/page.tsx';
  const orders = 'src/app/orders/page.tsx';
  assert.deepEqual(
    next.routes
      .filter((route) => route.kind === 'route')
      .map((route) => route.path)
      .sort(),
    ['/api/check', '/api/stock'],
  );
  assert.deepEqual(
    new Set(
      index.imports
        .filter((edge) => edge.target === 'src/data/catalog.ts')
        .map((edge) => edge.file),
    ),
    new Set([stock, confirmation, 'src/shop/catalog.ts']),
  );
  assert.doesNotMatch(files.get('src/shop/catalog.ts'), /costFen|delayMs/);
  assert.deepEqual(consumers(index, lookup), new Set(['src/app/page.tsx']));
  assert.match(
    files.get(lookup),
    /availability\(sku\)\.then\([\s\S]*?setLookup\(\{ state: 'ready'/,
  );
  assert.match(files.get(stock), /await delay\(item.delayMs\)/);
  assert.match(files.get(confirmation), /Number\(value.count\)/);
  assert.match(files.get(confirmation), /line.count > item.available/);
  assert.match(files.get(lookup), /Number\.isSafeInteger\(result.available\)/);
  assert.match(files.get(cart), /request.current\?\.abort\(\)/);
  assert.match(files.get(cart), /if \(controller.signal.aborted\) return/);
  assert.match(
    files.get(cart),
    /await fetch\('\/api\/check'[\s\S]*?response.status !== 204[\s\S]*?placeOrder\(note\)/,
  );
  for (const page of [cart, orders]) {
    assert.match(files.get(page), /totalUnits\(\w+\) <= 5 && totalFen\(\w+\) < 10000/);
    assert(
      index.references.some(
        (ref) =>
          ref.file === page &&
          ref.definition.file === 'src/shop/quantity.ts' &&
          ref.definition.name === 'totalUnits',
      ),
    );
  }
  assert.match(files.get('src/shop/ShopProvider.tsx'), /^'use client'/);
  assert.doesNotMatch(files.get(details), /^'use client'/);
  assert.deepEqual(
    consumers(index, button),
    new Set([
      account,
      editor,
      'src/app/cart/page.tsx',
      'src/app/products/[sku]/ProductDetails.tsx',
    ]),
  );
  assert.match(files.get(button), /type = 'button'/);
  assert.match(files.get(editor), /<button\s+type="submit"/);
  assert.match(files.get('tailwind.config.ts'), /\.\/src\/\*\*\/\*\.\{ts,tsx\}/);
  assert(
    index.gaps.some(
      (gap) => gap.file === 'src/app/page.tsx' && gap.reason.includes('动态 className'),
    ),
  );

  // 移除可解析的导入后，同名 JSX 不应继续算作本地按钮的消费者。
  const detached = new Map(files);
  detached.set(account, files.get(account).replace('@/components/ui/button', '@/missing/button'));
  const control = indexProject(detached);
  assert(!consumers(control, button).has(account));
  assert(
    control.gaps.some((gap) => gap.file === account && gap.reason.includes('@/missing/button')),
  );
}
