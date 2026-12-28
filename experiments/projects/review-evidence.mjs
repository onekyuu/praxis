import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { fingerprint } from '../evaluators/source/snapshot.mjs';
import { frozenMaterials } from './inputs.mjs';

export const evidenceVersion = 'project-evidence-v2.2';

// 复核者用匿名编号回指责任。原判、预期类别和分组只留在保管人侧。
export function verificationPacket(project, files, rows, submission) {
  const { requirements, conventions, review } = frozenMaterials(project);
  const tasks = rows.map(({ rule, responsibility, locations }, i) => ({
    id: 'R' + (i + 1),
    rule,
    responsibility,
    sites: locations,
  }));
  const packet = {
    evidenceVersion,
    requirements,
    conventions,
    tasks,
    files: Object.fromEntries(files),
  };
  if (submission) {
    assert(isDeepStrictEqual(files, review), '审查复核材料须与冻结整树一致，含依赖锁');
    packet.comparison = submission.comparison;
    packet.answer = submission.answer;
    packet.instructions =
      '逐条区分归属和指控是否成立。已核实与全部预设责任无关时，可用 unrelated 并说明排除依据。' +
      '无法判明用 unknown，能确定受影响责任时写明编号。额外真实问题用 extra。' +
      '只有推翻对照前提才填 control，同时以 applicability 写明原前提，以 refutation 说明何处事实如何推翻它。';
  } else {
    packet.instructions =
      '定义和消费者各自引用实现位置。说明、配置和依赖锁可以辅助，不能代替源码。';
  }
  return packet;
}

// 只更换六处取证契约。业务源码、对照类别和 v2 原始登记保留不动。
const revisions = {
  'admin-web': {
    export: {
      responsibility: '行程与日志导出中的业务列、公共编码和浏览器下载',
      scope:
        '分别引用两个页面实际发起下载的调用及各自行数据映射，再追到筛选结果的交接、编码调用和下载触发。另行判断文件归属。',
      locations: [
        'src/pages/visits/Visits.tsx:39',
        'src/pages/visits/Visits.tsx:42',
        'src/pages/journal/Journal.tsx:16',
        'src/pages/journal/Journal.tsx:19',
        'src/shared/ui/Results.tsx:49',
        'src/shared/ui/Results.tsx:57',
        'src/shared/ui/Results.tsx:63',
      ],
    },
    'name-policy': {
      responsibility: '行程负责人显示、行程导出与发送通知前的收件人取名',
      scope:
        '逐一引用人员查找、行程选项中实际显示姓名的位置、行程导出行和推送页发送前取名的消费者。核实发送后的姓名是否受同一时点约束。',
      locations: [
        'src/app/desk.ts:20',
        'src/pages/visits/Visits.tsx:32',
        'src/pages/visits/Visits.tsx:42',
        'src/pages/notifications/Notifications.tsx:10',
      ],
      equivalents: { 'src/app/desk.ts:20': ['src/app/desk.ts:22'] },
    },
    'result-view': {
      responsibility: '搜索、重置页码、分页显示和向导出回调交付匹配集合的职责',
      scope:
        '引用形成匹配集合、搜索时重置页码、截取当前页和按钮回传导出数据的位置。只判视图内部这些行为能否同放，文件下载实现另判。',
      locations: [
        'src/shared/ui/Results.tsx:22',
        'src/shared/ui/Results.tsx:33',
        'src/shared/ui/Results.tsx:39',
        'src/shared/ui/Results.tsx:49',
      ],
    },
  },
  'commerce-web': {
    'departed-cart': {
      responsibility: '购物车离页后未完成的确认与仓库接口的副作用',
      scope:
        '引用卸载清理、发送请求所用信号、成功与异常回调的过期检查和下单触发。回查并引用服务端余量核对和最终响应，说明中止客户端等待对服务端副作用的保证范围。',
      locations: [
        'src/app/cart/page.tsx:19',
        'src/app/cart/page.tsx:30',
        'src/app/cart/page.tsx:32',
        'src/app/cart/page.tsx:38',
        'src/app/cart/page.tsx:41',
        'src/app/api/check/route.ts:30',
        'src/app/api/check/route.ts:32',
      ],
    },
    'collection-receipt': {
      responsibility: '改名与调价后旧订单的自提人和成交价格',
      scope:
        '引用下单时记录姓名和商品行、后续改价如何更新商品、历史订单实际显示姓名及读取旧价格的路径。价格可从明细单价或按旧行计算合计取证。',
      locations: [
        'src/shop/ShopProvider.tsx:54',
        'src/shop/ShopProvider.tsx:43',
        'src/app/orders/page.tsx:21',
        'src/app/orders/page.tsx:26',
      ],
      equivalents: { 'src/app/orders/page.tsx:26': ['src/app/orders/page.tsx:31'] },
    },
  },
  'workspace-cli': {
    'test-setup': {
      responsibility: '连续预览与保存集成测试中的成功前提和解包',
      scope:
        '引用该测试的有效输入、默认站点、导入、新建目录和首次保存的解包点，说明失败时谁应终止。区分生产命令对真实输入失败的传播。已有文件拒绝由独立的资源规则核对。',
      locations: [
        'cli/tests/manifest.rs:10',
        'cli/tests/manifest.rs:11',
        'cli/tests/manifest.rs:12',
        'cli/tests/manifest.rs:19',
        'cli/tests/manifest.rs:21',
      ],
    },
  },
};

export function reviewRoots(project, input = frozenMaterials(project)) {
  assert.equal(input.frozen.version, 2, '取证修订只适用于 v2 题库');
  const patches = revisions[project] ?? {};
  const rows = input.roots.map((row) => {
    if (!Object.hasOwn(patches, row.root)) return row;
    const patch = patches[row.root];
    assert(
      row.variant !== 'fail' && !row.anchors && !row.equivalents,
      '必须单独处理含违规锚点或已有等价行的改动',
    );
    return { ...row, ...patch };
  });
  assert.equal(
    rows.filter((row) => row.scope).length,
    Object.keys(patches).length,
    '修订的责任与冻结材料不符',
  );
  return rows;
}

export function reviewPositions(roots) {
  return roots.map((row) => {
    const { rule, root, responsibility, variant } = row;
    const position = { rule, root, responsibility, variant };
    if (row.scope) position.evidence = fingerprint([evidenceVersion, row]);
    return position;
  });
}

if (import.meta.main) {
  const [project, ...extra] = process.argv.slice(2);
  assert(project && !extra.length, '须指定一个项目');
  console.log(JSON.stringify(reviewRoots(project), null, 2));
}
