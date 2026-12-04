# Praxis 源码对照实验

A 组关闭 Praxis，B 组启用 Praxis 的编码指导与源码审查。每项实验比较同一开发任务的两份交付，观察代码如何组织、公共实现如何复用，以及开发过程消耗了多少 token。

## 实验索引

| 开发任务 | 客户端与模型 | A 组源码 | B 组源码 | 对比报告 |
| --- | --- | --- | --- | --- |
| 领导行程 PC 管理端（React + TypeScript） | Codex · `gpt-6.2-sol` | [`cfa15d8`](evidance/Codex+GPT/a/admin-web/) | [`de8233e`](evidance/Codex+GPT/b/admin-web/) | [源码组织与 token 用量](reports/Codex+GPT/comparison.md) |

两组从同一基线 `8ca7241` 开始，使用相同的需求、模拟数据和推理档位。报告用表格、分页器、CSV 导出和页面样式的实际位置说明差异，并列出两组的 token 用量及统计口径。每组各有一次交付，Codex 客户端版本也有差异，结论限于本次对照。
