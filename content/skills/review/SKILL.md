---
name: review
description: Use when the user wants findings from reviewing a diff, branch, commit, pull request, or work in progress, including 代码审查、检查改动中的缺陷和审查后修复。
---

# 代码审查

当前会话模型在指定范围内核实问题并交付证据。先读[通用实施要求](../../guidance/implementation.md)。默认只读，只有用户已授权时才修复。

读取同包的 `../../workflows/review.md` 并执行其中的步骤。如果所用插件尚未部署工作流，依次锁定审查范围、核实调用链及问题影响，然后交付按影响排序的报告，列出位置、触发条件、证据及限制。获准修复时，仅处理授权范围内的问题并复验。

## 按需读取规范

- 书写问题读[书写](../../guidance/writing.md)。职责及拆分问题读[设计](../../guidance/design.md)。文件组织与依赖读[模块](../../guidance/modules.md)。数据、错误、异步、安全或资源问题读[边界](../../guidance/boundaries.md)。
- 涉及接口、资源权限、后台任务或有副作用的服务调用时读[后端服务](../../guidance/backend.md)。涉及表结构、SQL、ORM 查询、事务或迁移时读[关系型数据库](../../guidance/database.md)。其余技术专项按[规范索引](../../guidance/README.md)选读。
- 核实行为时读[验证规范](../../guidance/verification.md)。使用只读检查，可能改变工作区或外部状态的检查改在隔离环境执行。评估测试先行记录或进入修复时读 [TDD](../../guidance/tdd.md)。
