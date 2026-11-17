# 第一阶段实验结果

实验在 macOS arm64 上使用 Codex CLI `0.169.0-alpha.11.1`、`gpt-6.1-sol`，推理强度为 `high`。 [冻结计划](../../plans/pilot-v0-ab-01/plan.md) · [逐次结果](results.csv)

## 结论

- **FE-01 地图图例切换。** 更新 React 和 TypeScript 规范后，行为验收及三项质量条款全部通过。新增图层缺少图例时，类型检查报错，补齐后通过。 [验收记录](https://github.com/onekyuu/praxis/blob/b2388154ebe8f12c6e5b84d841d67c6a00b688fc/experiments/runs/pilot-v0-fe01-b-recheck-01/report.md)
- **FE-02 刷新保留订单筛选。** 两组均通过行为验收和全部质量条款。刷新后保留筛选，订单列表与计数一致。

## A/B 对比

A 关闭 Praxis，B 启用 Praxis。行为验收、红绿证据和用量取自冻结 A/B 批次。质量按条款计，FE-01 采用规范更新后的评分。

| 题目                   | 行为验收 A / B | 质量条款 A / B | 证实红绿 A / B | 总 token A / B        | B 的配对 token 变化中位数 | B 的配对耗时变化中位数 |
| ---------------------- | -------------- | -------------- | -------------- | --------------------- | ------------------------: | ---------------------: |
| FE-01 地图图例切换     | 3/3 · 3/3      | 3/3 · 3/3      | 0/3 · 3/3      | 778,160 · 1,055,256   |                   +37.20% |                 +8.36% |
| FE-02 刷新保留订单筛选 | 3/3 · 3/3      | 3/3 · 3/3      | 1/3 · 3/3      | 2,083,316 · 3,172,568 |                   +38.31% |                +32.16% |

## 数据与复现

- 用 `included_in_ab` 选取正式 A/B 数据，以 `batch`、`case` 和 `pair` 匹配 A、B。先算每对的相对变化 `(B / A) - 1`，再取中位数。`total_tokens` 为输入和输出之和，缓存输入已计入输入。`wall_seconds` 统计候选会话耗时。
- `quality_q1` 至 `quality_q3` 按题卡顺序记录各质量条款。用对应题卡重建固定起点，安装锁定依赖，运行独立验收。完整 A/B 重跑沿用冻结计划和现有 runner，需要本机配置、可用的 Codex CLI 登录和对应的 Praxis 包。 [FE-01 题卡](../../suites/pilot-v0/cases/FE-01/README.md) · [FE-02 题卡](../../suites/pilot-v0/cases/FE-02/README.md) · [运行入口](../../suites/pilot-v0/run.py)
- 复核历史交付可从归档提交取得候选补丁、验收日志和评分依据。 [原始运行归档](https://github.com/onekyuu/praxis/tree/b2388154ebe8f12c6e5b84d841d67c6a00b688fc/experiments/runs)
