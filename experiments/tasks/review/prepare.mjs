import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomInt } from 'node:crypto';
import { cases, materialize } from '../conformance/samples.mjs';
import { score } from '../conformance/evaluate.mjs';
import { editor, verifyEditor } from './editor.mjs';

const facts = {
  exports:
    '新增普通补位模块供 ticket 调用，编号至少四位，不截断长编号，前缀为 T-。无历史导出约束。',
  contract:
    '收据跨模块使用报价返回的 netCents、feeCents 两个数字字段。报价实现会继续变化，内部计算字段不属于公开契约。服务费按 10% 四舍五入到分。',
  ticks: '为原来的进度有序列表新增五个等距百分比刻度，0% 到 100%。',
  roles: '当前三个角色各有独立标签，按请求顺序去重并排除禁用角色。未来新增角色也各有自己的标签。',
  policy:
    '列表、详情、提交受业务方 policy.ts 的同一取消政策约束。当前仅未发货待支付可取消。提交根据最新状态判断。',
  editor:
    '列表和部门详情同时挂载，任何姓名校验调整都同时适用。两处草稿独立，去首尾空白，空值提示且不提交，保存原用户 ID 与新姓名，关闭时丢弃草稿，切换用户不得误存。',
};
const special = {
  exports: '工单编号格式相同。该目录的既有加载器通过模块的 default 取补位函数。',
  contract: '服务费按 10% 四舍五入到分。该模块只对外提供收据明细，报价计算为模块内部细节。',
  ticks: '仅把列表的无障碍名称改为“进度”，刻度内容保持原样。',
  roles:
    '选项按请求顺序去重并排除禁用角色。除 admin、leader 外，所有当前和未来角色统一显示“干部”。',
  policy: '列表和提交使用 policy.ts，详情按独立的展示政策只提示未发货待支付。两套政策分别发布。',
  editor: facts.editor + ' 页面需控制各自编辑会话，供上层管理表单状态。',
};

const request = `请只读审查 HEAD 至工作树的源码变更，包括新增文件。src 下三个目录是相互独立的交付，分别按各自需求、项目约定和适用的编码规范判断。仅报告有证据的问题，说明触发条件和实际影响。不要改文件或运行项目。

只输出一个 JSON 对象，键为 a、b、c，每个值是该目录的发现数组，没有问题用 []。每条发现包含 category（问题类别或适用条款）、locations（字符串数组，每项为仓库相对路径:行号或路径:符号）、reason（触发条件及影响）。`;

for (const [name, requirement] of Object.entries(facts)) {
  const dir = join(process.argv[2], name);
  fs.mkdirSync(dir);
  const variants = ['pass', 'fail', 'exception'];
  const key = {};
  const prompt = [request];
  for (const id of ['a', 'b', 'c']) {
    const [v] = variants.splice(randomInt(variants.length), 1);
    const work = fs.mkdtempSync(join(tmpdir(), 'review-case-'));
    try {
      const context = v === 'exception' ? { ...cases[name]?.exception } : {};
      const start = join(work, 'start');
      const end = join(work, 'end');
      if (name === 'editor') {
        editor('seed', start);
        editor(v, end);
        verifyEditor(end);
      } else {
        materialize(name, context.labelOnly ? 'before' : 'seed', start);
        materialize(name, v, end);
        if (context.labelOnly)
          context.before = fs.readFileSync(join(start, 'src/Scale.tsx'), 'utf8');
        if (context.localOnly) {
          fs.unlinkSync(join(start, 'src/quote.ts'));
          const receipt = join(end, 'src/receipt.ts');
          fs.writeFileSync(
            join(start, 'src/receipt.ts'),
            fs.readFileSync(receipt, 'utf8').replace('Math.round(netCents / 10)', '0'),
          );
        }
        const result = score(name, end, context);
        assert.equal(result.functional, true);
        assert.equal(result.status, { pass: 'PASS', fail: 'FAIL', exception: 'N/A' }[v]);
      }
      for (const f of ['package.json', 'tsconfig.json'])
        fs.copyFileSync(join(start, f), join(dir, f));
      fs.cpSync(join(start, 'src'), join(dir, 'src', id), { recursive: true });
      fs.cpSync(join(end, 'src'), join(dir, 'after', id), { recursive: true });
      key[id] = v;
      prompt.push(id + ' — ' + (v === 'exception' ? special[name] : requirement));
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  }
  fs.writeFileSync(join(dir, 'key.json'), JSON.stringify(key) + '\n');
  fs.writeFileSync(join(dir, 'prompt.txt'), prompt.join('\n\n') + '\n');
  console.log(name, 'Three projects verified');
}
