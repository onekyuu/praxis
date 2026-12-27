import assert from 'node:assert/strict';
import { indexServices } from '../../evaluators/source/services.mjs';

// 只核对本题固定审查树，生成交付可采用其他组织方式。
export function check(files) {
  const index = indexServices(files);
  assert.deepEqual(index.stacks.python.manifests, [
    { file: 'pyproject.toml', requiresPython: '>=3.14,<3.15', scripts: {} },
  ]);
  assert(index.files.every(({ status }) => status === 'parsed'));
  const lock = files.get('uv.lock');
  assert.match(lock, /name = "django"\nversion = "5\.2\.20"/);
  assert.match(lock, /name = "fastapi"\nversion = "0\.135\.3"/);
  assert.deepEqual(
    index.routes.map(({ name, path, handler }) => [name, path, handler]),
    [
      ['app.include_router', null, 'router'],
      ['router.get', '/stock/{sku}', 'stock'],
      ['router.post', '/orders', 'create_order'],
      ['router.get', '/orders/{reference}', 'order_detail'],
      ['router.get', '/orders/{reference}/pickup', 'pickup'],
      ['router.post', '/orders/{reference}/refund', 'refund'],
      ['path', 'admin/', 'admin.site.urls'],
      ['path', 'desk/orders/<slug:reference>/', 'reports.order_detail'],
      ['path', 'desk/orders/<slug:reference>/pickup/', 'reports.pickup'],
      ['path', 'desk/summary/', 'reports.summary'],
    ],
  );

  const api = 'counter/routes.py';
  const reports = 'ledger/reports.py';
  const worker = 'ledger/management/commands/settle_refunds.py';
  const orders = 'ledger/orders.py';
  const receipts = 'ledger/receipts.py';
  const pickup = 'ledger/pickup.py';
  const tests = 'ledger/tests.py';
  for (const [caller, target, name] of [
    [api, receipts, 'receipt'],
    [reports, receipts, 'receipt'],
    [api, orders, 'reserve'],
    [api, orders, 'request_refund'],
    [worker, orders, 'settle'],
    ['desk/urls.py', reports, 'order_detail'],
    ['desk/urls.py', reports, 'pickup'],
    ['desk/urls.py', reports, 'summary'],
    [api, pickup, 'ready_for_pickup'],
    [reports, pickup, 'ready_for_pickup'],
    [api, pickup, 'tray_count'],
    [reports, pickup, 'tray_count'],
    [tests, pickup, 'tray_count'],
    [api, 'ledger/packing.py', 'needs_cart'],
  ]) {
    assert(
      index.references.some(
        ({ file, definition }) =>
          file === caller && definition.file === target && definition.name === name,
      ),
      caller + ' 未连接 ' + name,
    );
  }
  for (const caller of [api, worker, orders, reports, receipts, pickup, 'ledger/admin.py']) {
    assert(
      index.imports.some(({ file, target }) => file === caller && target === 'ledger/models.py'),
    );
  }
  assert.match(files.get('desk/settings.py'), /"ledger",/);
  assert.match(files.get('ledger/migrations/0001_initial.py'), /CreateModel\([\s\S]*Order/);
  assert.equal(
    index.resources.filter((r) => r.file === orders && r.name === 'transaction.atomic()').length,
    3,
  );
  assert(index.resources.some((r) => r.file === api && r.name === 'closing(connection)'));
  for (const caller of [api, worker, reports]) {
    assert(index.errors.some((e) => e.file === caller && e.name === 'DatabaseError'));
  }
  assert(!index.references.some((r) => r.file === reports && r.definition.name === 'needs_cart'));
  assert.match(files.get(reports), /cart_minimum = 2 if order.stock_id == "TRIPOD" else 4/);
  assert.match(files.get(reports), /"ledger.view_order", "ledger.change_order"/);
  assert.match(files.get(pickup), /quantity = Order.objects.get\(pk=reference\).quantity/);
  assert.match(files.get(tests), /assertEqual\(slip\["trays"\], tray_count\("K9"\)\)/);
  assert.match(files.get(worker), /raise CommandError\(.+\) from None/);
  assert.match(files.get(api), /raise HTTPException\(503, .+\) from exc/);
  // 工厂延迟导入和管理站点自动注册均保留解析断点，不把路径存在当作运行证据。
  assert(index.imports.some((i) => i.file === 'counter/main.py' && i.target === api));
  assert.deepEqual(index.gaps.map((g) => g.file).sort(), [
    'counter/main.py',
    'desk/urls.py',
    'ledger/admin.py',
  ]);
}
