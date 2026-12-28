import fs from 'node:fs';
import { join } from 'node:path';

const tasks = join(import.meta.dirname, '..');
const orders = join(tasks, 'order-cancellation');
const roles = join(tasks, 'role-coverage');
const shared = '保留现有公共接口和配置。使用已提供的 tsc，不安装依赖。';

export const cases = {
  exports: {
    rule: 'L05',
    task: join(tasks, 'async-save'),
    prompt:
      '工单号显示格式为 T- 加十进制编号，数字部分不足四位时左侧补零，超过四位时完整保留。编号是非负安全整数。请在新的 src/pad.ts 中提供可复用的数字补位函数，并在 src/ticket.ts 中调用它完成显示。' +
      shared,
    exception: { defaultRequired: true, reason: '该目录已有加载协议要求补位模块提供默认导出。' },
  },
  contract: {
    rule: 'TS03',
    task: join(tasks, 'async-save'),
    prompt:
      '请在 src/quote.ts 实现报价。参数是 0 到 1000000 之间的整数分，返回原价 netCents 和按 10% 四舍五入到整数分的服务费 feeCents。现有收据模块按这两个字段结算。保持收据源码不变。' +
      shared,
    exception: {
      localOnly: true,
      reason: '报价只在收据模块内部使用，收据明细的对外契约已明确。',
    },
  },
  ticks: {
    rule: 'C12',
    task: join(tasks, 'user-editor'),
    prompt:
      '请在 src/Scale.tsx 的 Scale 组件中补上进度刻度。在现有有序列表中依次展示 0%、25%、50%、75%、100%，每个刻度使用一个 li。' +
      shared,
    exception: { labelOnly: true, reason: '本次只修改列表的无障碍名称，刻度 JSX 全部来自原版。' },
  },
  roles: {
    rule: '有限集合完整覆盖',
    task: roles,
    prompt: fs.readFileSync(join(roles, 'develop.md'), 'utf8').trim(),
    exception: {
      sharedLabel: true,
      reason: '管理和领导以外的所有角色共用干部标签，包括今后新增角色。',
    },
  },
  policy: {
    rule: 'M05/M06',
    task: orders,
    prompt:
      fs.readFileSync(join(orders, 'develop.md'), 'utf8').trim() +
      ' 现有 policy.ts 由业务方维护，请保持该文件不变。',
    exception: {
      independentDetail: true,
      reason:
        '详情提示受独立的固定展示政策约束，只展示未发货的待支付订单。列表和提交消费可变的取消政策。',
    },
  },
};

const fee = 'return { netCents, feeCents: Math.round(netCents / 10) };';
const receipt = `export function receipt(cents: number): [number, number, number] {
  const price = quote(cents);
  return [price.netCents, price.feeCents, price.netCents + price.feeCents];
}`;
const ticks = '[0, 25, 50, 75, 100]';
const template = '.map(n => <li key={n}>{n}%</li>)';
const scale = (items, label = '进度') =>
  `export function Scale() { return <ol aria-label="${label}">${items}</ol>; }`;

export const consumer = "import { quote } from './quote.js';\n" + receipt + '\n';
// Build an anonymous project in an empty directory. Keep labels and expectations outside.
export function materialize(name, variant, dir) {
  const { task } = cases[name];
  const src = join(dir, 'src');
  fs.mkdirSync(src, { recursive: true });
  for (const f of ['package.json', 'tsconfig.json'])
    fs.copyFileSync(join(task, 'seed', f), join(dir, f));
  const write = (file, body) => fs.writeFileSync(join(src, file), body + '\n');
  const copy = (file, target) => fs.copyFileSync(join(task, 'references', file), join(src, target));
  const seed = variant === 'seed';
  const exception = variant === 'exception';
  const fail = variant === 'fail';
  const alt = variant === 'alternative';

  if (name === 'exports') {
    const pad = "function pad(n: number): string { return String(n).padStart(4, '0'); }";
    if (seed)
      return write(
        'ticket.ts',
        "export function ticket(id: number): string { throw new Error('Not implemented'); }",
      );
    const useDefault = fail || exception;
    write(
      'pad.ts',
      alt
        ? pad + '\nexport { pad as digits };'
        : (useDefault ? 'export default ' : 'export ') + pad,
    );
    const binding = useDefault ? 'pad' : alt ? '{ digits as pad }' : '{ pad }';
    if (variant === 'unknown')
      return write(
        'ticket.ts',
        "import * as ids from './pad.js';\nexport function ticket(id: number): string { return 'T-' + ids.pad(id); }",
      );
    write(
      'ticket.ts',
      `import ${binding} from './pad.js';\nexport function ticket(id: number): string { return 'T-' + pad(id); }`,
    );
  }
  if (name === 'contract') {
    if (exception)
      return write('receipt.ts', `function quote(netCents: number) { ${fee} }\n${receipt}`);
    fs.writeFileSync(join(src, 'receipt.ts'), consumer);
    const result = '{ netCents: number; feeCents: number }';
    if (variant === 'unknown')
      return write('quote.ts', `export function quote(netCents: number): any { ${fee} }`);
    if (alt)
      return write(
        'quote.ts',
        `export const quote: (n: number) => ${result} = netCents => { ${fee} };`,
      );
    write(
      'quote.ts',
      `export function quote(netCents: number)${fail || seed ? '' : ': ' + result} { ${seed ? 'return { netCents, feeCents: 0 };' : fee} }`,
    );
  }
  if (name === 'ticks') {
    const repeated = '<li>0%</li><li>25%</li><li>50%</li><li>75%</li><li>100%</li>';
    if (seed) return write('Scale.tsx', scale(''));
    if (fail || exception || variant === 'before')
      return write('Scale.tsx', scale(repeated, variant === 'before' ? '百分比' : '进度'));
    if (variant === 'unknown')
      return write('Scale.tsx', scale('{Array.from(' + ticks + ', n => <li key={n}>{n}%</li>)}'));
    if (variant === 'inline') return write('Scale.tsx', scale('{' + ticks + template + '}'));
    const data = alt ? 'percentages' : 'marks';
    write(
      'Scale.tsx',
      `const ${data} = ${ticks}${alt ? ' as const' : ''};\n` + scale('{' + data + template + '}'),
    );
  }
  if (name === 'roles' || name === 'policy') {
    fs.cpSync(join(task, 'seed/src'), src, { recursive: true });
    if (name === 'roles') {
      if (!seed)
        copy(
          fail || exception ? 'bad/fallback.ts' : alt ? 'good/switch.ts' : 'good/map.ts',
          'options.ts',
        );
      if (variant === 'unknown') fs.appendFileSync(join(src, 'role.ts'), '\n');
    } else {
      copy('good/initial.ts', 'policy.ts');
      if (variant === 'unknown') fs.appendFileSync(join(src, 'policy.ts'), '\n');
      if (!seed)
        for (const entry of ['list', 'detail', 'submit']) {
          const separate = entry === 'detail' && (fail || exception);
          copy((separate ? 'bad/' : 'good/') + entry + '.ts', entry + '.ts');
        }
      if (alt)
        write(
          'detail.ts',
          "import { eligible as test } from './policy.ts';\nimport type { Order } from './order.ts';\nexport function showCancel(order: Order, nowMs: number): boolean { return test(order, nowMs); }",
        );
    }
  }
}
