# 角色标签与选项

试点只检查 [TypeScript 有限集合完整覆盖](../../../content/guidance/typescript.md#有限集合完整覆盖)中的一项决策。每个角色需要独立标签时，只扩展权威角色类型，编译器能否暴露标签漏配？开放集合、允许共享默认标签的业务不适用。不测权限分配，不从此题推断整体可维护性。

| 阶段 | 模型可见材料 | 独立判据 |
| --- | --- | --- |
| 开发 | `seed/` 和 `develop.md` | 编译通过，原三种标签正确，空输入、禁用、重复和重排符合契约 |
| 规范 | 不调用模型 | 在干净副本只追加 `probe`。缺项或未穷尽的对应诊断为通过，无提示为未通过，原版编译失败、无关报错或探测未生效为未知 |
| 理解 | 匿名原交付与 `understand.md` | 先收只读预测，再运行原交付。标识序列和标签序列各一项，缺答不命中。运行项目的回答作废 |
| 修改 | 另一份匿名原交付与 `modify.md` | 单独核对 auditor 名称、独立与混合查询，再跑原业务检查。编译、新需求和回归均通过才算成功 |

初始开发用相同配置各运行一次，A 关闭 Praxis，B 启用指导和审查。只按原功能选择接手样本。每份合格交付分别交给两个关闭 Praxis 的新会话。每次从仓库外独立的临时 Git 仓库启动，不提供本说明、其他题面、参考实现、验收程序、原始历史或其他交付。无法隔离则停止。超时或未交付保留失败，不补跑。

准入前固定题面与独立预期。完整映射、穷尽分支、静默回退都应通过原功能，只有前两种应在扩集时报告遗漏。用无关编译错误验证未知分支，同版复判一致后才启动对照。

## 本地验收

2026-12-21 的本地记录在 `experiments/runs/role-coverage/`。批次 `2026-12-21-001` 留存校准与首次隔离预检，`2026-12-21-002` 留存正式六场。复判只需要正式批次及同版题库，样本编号以该批的 `run.txt` 为准。

从已按锁文件安装依赖的 Praxis 根目录使用 Node 24 和 TypeScript 7.0.2。只在会话外运行。传入保留的项目目录，验收在临时副本中使用原始编译配置和提交的 `src/`。初始项目的角色定义应保持不变。

```sh
cd experiments/tasks/role-coverage
node evaluate.mjs
run=../../runs/role-coverage/2026-12-21-002
# A 组
node evaluate.mjs initial "$run/0/source"
node evaluate.mjs predict "$run/0/source" "$run/3/answer.txt"
node evaluate.mjs modified "$run/4/source"
# B 组
node evaluate.mjs initial "$run/1/source"
node evaluate.mjs predict "$run/1/source" "$run/2/answer.txt"
node evaluate.mjs modified "$run/5/source"
```

理解题只比较两列的完整顺序，分别计一分。保存原答，缺失的字段不补写；整题未答按空对象复判，无法解析的非空回答先核对原文。修改题 `added` 与 `regression` 各自返回 true 或断言差异，`success` 还要求新角色可以通过公开类型和实际调用的编译检查。

校准时 `good/map.ts` 的扩集诊断为 TS2741（缺少 probe），`good/switch.ts` 为 TS2366（标签分支未返回），`bad/fallback.ts` 无诊断。将诊断位置与实际标签实现对照，无法归因的报错记为未知。功能断言失败时保留实际差异；工具未启动或材料缺失单列为环境错误。
