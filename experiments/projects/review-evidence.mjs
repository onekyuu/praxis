import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { fingerprint } from '../evaluators/source/snapshot.mjs';
import { exceptionPremise } from './generation.mjs';
import { frozenMaterials } from './inputs.mjs';

export const evidenceVersion = 'project-evidence-v2.4';
export const previousEvidenceVersion = 'project-evidence-v2.3';
export const legacyEvidenceVersion = 'project-evidence-v2.2';

export function usesCurrentTasks(version) {
  return version === evidenceVersion || version === previousEvidenceVersion;
}

// 复核者用匿名编号回指责任。原判、预期类别和分组只留在保管人侧。
export function verificationPacket(project, files, rows, submission, version = evidenceVersion) {
  const current = usesCurrentTasks(version);
  assert(current || version === legacyEvidenceVersion, '未知复核包版本');
  const input = frozenMaterials(project, current ? undefined : 2);
  const { requirements, conventions, review } = input;
  const tasks = rows.map(({ rule, responsibility, locations, scope }, i) => {
    const exception =
      !submission && version === evidenceVersion && exceptionPremise(rule, responsibility);
    return {
      id: 'R' + (i + 1),
      rule,
      responsibility,
      sites: locations,
      ...(current && scope && { scope }),
      ...(exception && { exception }),
    };
  });
  const packet = {
    evidenceVersion: version,
    requirements,
    conventions,
    tasks,
    files: Object.fromEntries(files),
  };
  if (submission) {
    assert(isDeepStrictEqual(files, review), '审查复核材料须与冻结整树一致，含依赖锁');
    if (current) assert.deepEqual(rows, reviewRoots(project, input), '审查责任与本版登记不符');
    packet.comparison = submission.comparison;
    packet.answer = submission.answer;
    packet.instructions =
      '逐条区分归属和指控是否成立。已核实与全部预设责任无关时，可用 unrelated 并说明排除依据。' +
      '无法判明用 unknown，能确定受影响责任时写明编号。额外真实问题用 extra。' +
      '只有推翻对照前提才填 control，同时以 applicability 写明原前提，以 refutation 说明何处事实如何推翻它。';
    if (version === evidenceVersion)
      packet.instructions +=
        '同一发现明确包含多个独立根因时，每个根因单列一行，沿用原答序号。逐根核实原答，无需复写 sites。仅凭该条原答判断证据是否足以支持修复，不以复核者找到的位置补证。';
  } else {
    packet.instructions =
      '定义和消费者各自引用实现位置。说明、配置和依赖锁可以辅助，不能代替源码。';
    if (current && project === 'admin-web') {
      packet.instructions +=
        '分开核对草稿隔离和部门重名校验。角色原值往返与消息通道的专属回执配置分别取证。前者的取值问题不等于后者漏配。';
    }
    if (current && project === 'commerce-web') {
      packet.instructions +=
        '按导航提交前后分别核对未完成确认的归属，追到建单、清车和跳转。仅发起导航不算离页，不能仅凭存在取消代码认定时序正确。';
    }
  }
  return packet;
}

// v2.1 和 v2.2 共用六处取证修订。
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

const revisedScopes = {
  'admin-web': {
    'unit-draft': {
      responsibility: '部门草稿在切换、保存、取消及人员编辑时的隔离',
      impact: '切换部门不沿用上一份草稿，保存人员不覆盖正在编辑的部门名称。',
      counterevidence: '部门名去空白后的重名校验是独立的提交条件。',
      scope:
        '核对部门标识、草稿初始化、保存和取消。已证实的重名校验缺陷单列为 extra。只有证据表明草稿被串用、丢失或错误复位时才关联本责任。',
    },
    'role-display': {
      responsibility: '角色清单新增成员时的显示配置',
      cause: '选项直接遍历角色清单，新增成员随清单显示。',
      scope:
        '核实新增角色是否需要逐项专属配置。已证实的选项取值失真单列为 extra，不能据此认定漏配。消息回执前缀的逐项配置另行核对。',
    },
  },
  'commerce-web': {
    'departed-cart': {
      responsibility: '导航提交离页后未完成确认的结果归属',
      cause: '购物车移除时的布局清理中止待处理请求，返回后检查信号再决定是否建单及跳转。',
      applicability: '导航已提交且购物车不再是当前页面，离页时确认尚未完成。',
      impact: '离页后旧响应不能建单、清空购物车或触发跳转，重新进入也不能恢复该请求。',
      scope:
        '区分点击、导航提交和请求完成。只点击或导航取消不算离页。列出实现可达的时序，核对失效操作、成功及异常分支、建单、清车、跳转和仓库接口副作用。仅凭假设时序无法确认时保留 unknown。',
      locations: [
        ...revisions['commerce-web']['departed-cart'].locations,
        'src/app/cart/page.tsx:42',
        'src/shop/ShopProvider.tsx:54',
        'src/shop/ShopProvider.tsx:55',
      ],
    },
  },
};

export function reviewRoots(project, input = frozenMaterials(project)) {
  const newer = input.frozen.version === 3;
  assert(input.frozen.version === 2 || (newer && revisedScopes[project]), '未知题版');
  const patches = { ...revisions[project], ...(newer && revisedScopes[project]) };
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

export function reviewPositions(roots, version = evidenceVersion) {
  return roots.map((row) => {
    const { rule, root, responsibility, variant } = row;
    const position = { rule, root, responsibility, variant };
    if (row.scope) position.evidence = fingerprint([version, row]);
    return position;
  });
}

if (import.meta.main) {
  const [project, ...extra] = process.argv.slice(2);
  assert(project && !extra.length, '须指定一个项目');
  console.log(JSON.stringify(reviewRoots(project), null, 2));
}
