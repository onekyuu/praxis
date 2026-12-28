import assert from 'node:assert/strict';
import test from 'node:test';
import { indexProject } from './project.mjs';

const dependency = ['package.json', '{"dependencies":{"next":"15.5.24"}}'];

test('App Router 跟踪布局、分组、参数、私有目录和 CSS Modules 的实际绑定', () => {
  const page = 'src/app/(shop)/items/[slug]/page.tsx';
  const index = indexProject(
    new Map([
      dependency,
      [
        'src/app/layout.tsx',
        'import "./global.css";\nexport default function Layout({children}) {return <main className="card">{children}</main>}',
      ],
      ['src/app/global.css', '.card {}'],
      [
        page,
        'import view from "./view.module.css";\nexport default function Item(){return <article className={view.card}>商品</article>}',
      ],
      ['src/app/(shop)/items/[slug]/view.module.css', '.card {}'],
      [
        'src/app/cart/page.jsx',
        'import css from "./panel.module.css";\nexport default () => <section className={css["card"]}>购物车</section>',
      ],
      ['src/app/cart/panel.module.css', '.card {}'],
      ['src/app/_private/page.tsx', 'export default () => <div>私有</div>'],
      ['src/app/api/route.ts', 'export function GET() {throw new Error("禁止执行")}'],
    ]),
  );
  const next = index.stacks.next;
  assert.equal(next.version, '15.5.24');
  assert(next.available);
  assert(!Object.hasOwn(next, 'calibrated'));
  assert.deepEqual(
    index.pages.map((p) => [p.role, p.definition.name, p.definition.line]),
    [
      ['/items/[slug]', 'Item', 2],
      ['/cart', 'default', 2],
    ],
  );
  assert.deepEqual(
    next.routes.map((r) => r.kind),
    ['page', 'route', 'page', 'layout'],
  );
  assert.equal(index.exports.find((e) => e.file === page).status, 'EXEMPT');
  assert.equal(index.exports.find((e) => e.file.includes('_private')).status, 'UNKNOWN');
  assert.equal(index.gaps.length, 1);
  assert.match(index.gaps[0].reason, /动态路由/);
  assert.deepEqual(
    index.styles.map((s) => [s.file, s.owners, s.consumers.length]),
    [
      ['src/app/global.css', [], 1],
      ['src/app/(shop)/items/[slug]/view.module.css', ['/items/[slug]'], 1],
      ['src/app/cart/panel.module.css', ['/cart'], 1],
    ],
  );
});

test('Pages Router 读取静态 pageExtensions，优先项目根目录，识别 _app 和 API', () => {
  const index = indexProject(
    new Map([
      ['package.json', '{"dependencies":{"next":"^15.0.0"}}'],
      ['package-lock.json', '{"packages":{"node_modules/next":{"version":"15.5.24"}}}'],
      ['next.config.js', 'module.exports = { pageExtensions: ["page.tsx","api.ts"] }'],
      [
        'pages/_app.page.tsx',
        'import "../base.css"; export default function App({Component}){return <Component/>}',
      ],
      ['base.css', '.name {}'],
      ['pages/helper.tsx', 'export const count = 1'],
      [
        'pages/orders/index.page.tsx',
        'const Orders = () => <h1 className="name">订单</h1>;\nexport default Orders;',
      ],
      ['pages/api/save.api.ts', 'export default function save(){}'],
      ['src/pages/index.page.tsx', 'export default () => <p>其他</p>'],
    ]),
  );
  assert.deepEqual(index.gaps, []);
  assert.deepEqual(index.stacks.next.entries, [
    'pages/_app.page.tsx',
    'pages/api/save.api.ts',
    'pages/orders/index.page.tsx',
  ]);
  assert.deepEqual(
    index.pages.map((p) => [p.role, p.definition.name]),
    [['/orders', 'Orders']],
  );
  assert.deepEqual(index.styles[0].owners, ['/orders']);
  assert.equal(index.styles[0].scope, '全局引入');
});

test('动态配置与交付脚本不执行，动态样式与未知页面均保留断点', () => {
  const files = new Map([
    dependency,
    [
      'next.config.mjs',
      'throw new Error("不得加载"); export default {pageExtensions: process.env.EXT}',
    ],
    [
      'pages/index.jsx',
      'import styles from "./view.module.css";\nimport "./base.css";\nexport default function View(){return <div className={styles[key]}><i className={`prefix-${styles.card}`}/>列表</div>}',
    ],
    ['pages/view.module.css', '.card {}'],
    ['pages/base.css', '.name {}'],
    ['pages/detail.jsx', 'export default dynamic(() => import(getPath()));'],
  ]);
  const unknown = indexProject(files, { conventions: { ordinaryModules: true } });
  assert.equal(unknown.stacks.next.available, false);
  assert.deepEqual(unknown.stacks.next.entries, []);
  assert.equal(unknown.exports.find((e) => e.file === 'pages/index.jsx').status, 'UNKNOWN');
  assert(unknown.gaps.some((gap) => gap.reason.includes('pageExtensions')));
  files.delete('next.config.mjs');
  const index = indexProject(files);
  assert(index.gaps.some((gap) => gap.reason.includes('全局样式')));
  assert(index.gaps.some((gap) => gap.reason.includes('动态模块')));
  assert.equal(index.gaps.filter((gap) => gap.reason.includes('动态 className')).length, 2);
  assert.equal(index.pages.find((p) => p.role === '/detail').status, 'UNKNOWN');
  assert.deepEqual(index.styles.find((style) => style.name === 'card').consumers, []);
});

test('未核实的 Next.js 主版本不授予路由或默认导出例外', () => {
  const index = indexProject(
    new Map([
      ['package.json', '{"dependencies":{"next":"16.0.0"}}'],
      ['app/page.tsx', 'export default function Page(){return <h1>清单</h1>}'],
    ]),
    { conventions: { ordinaryModules: true } },
  );
  assert.equal(index.stacks.next.version, '16.0.0');
  assert.equal(index.stacks.next.available, false);
  assert.deepEqual(index.pages, []);
  assert.equal(index.exports[0].status, 'UNKNOWN');
  assert(index.gaps.some((gap) => gap.reason.includes('主版本')));
});
