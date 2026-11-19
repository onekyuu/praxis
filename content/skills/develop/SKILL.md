---
name: develop
description: Use when the user wants code changes for a feature, planned behavior change, or refactor, including 新增功能、实现需求、修改行为和重构。
---

# 功能开发

当前会话模型交付授权范围内的代码和实际验证证据。先读[通用实施要求](../../guidance/implementation.md)，确认项目约定、正确性和授权边界。

读取同包的 `../../workflows/develop.md` 并执行其中的步骤。如果所用插件尚未部署工作流，依次确认行为契约与范围、读取适用规范和选择验证策略、实施并检查受影响的调用方，最后对照最终差异交付改动、实际检查和限制。

## 按需读取规范

- 改代码书写时读[命名与控制流](../../guidance/writing.md)。调整职责、接口或拆分时读[设计](../../guidance/design.md)。改文件组织、导出或依赖时读[模块](../../guidance/modules.md)。涉及数据、状态、输入、错误、异步或资源时读[边界](../../guidance/boundaries.md)。
- 涉及接口、资源权限、后台任务或有副作用的服务调用时读[后端服务](../../guidance/backend.md)。涉及表结构、SQL、ORM 查询、事务或迁移时读[关系型数据库](../../guidance/database.md)。修改 Python 实现时读 [Python](../../guidance/python.md)。其余技术专项按[规范索引](../../guidance/README.md)选读。
- 选择验证方式时读 [TDD](../../guidance/tdd.md) 和[验证规范](../../guidance/verification.md)，确定失败先行、既有行为刻画或产物检查。明确要求 TDD 却无法执行时，按策略报告并等待调整。
