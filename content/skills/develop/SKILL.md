---
name: develop
description: Use when the user requests a feature design or design comparison, or wants code changes for a feature, planned behavior change, or refactor, including 功能设计、方案比较、新增功能、实现需求、修改行为和重构。
---

# 功能开发

当前会话模型按任务范围交付设计或代码及实际验证证据。先读[通用实施要求](../../guidance/implementation.md)，确认项目约定和授权边界。在 Git 仓库实施时，首次写入前选好任务分支，功能验证完成后按生效的本地提交偏好收尾。

开始写代码前，若要创建项目或可独立使用的子项目，而目标目录为空或只有 README、锁文件等零散资产，先按[项目初始化工作流](../../workflows/setup-project.md)展示推荐、等待选择和预览确认。单文件工具也适用。已有结构可承接需求时，直接按[功能开发工作流](../../workflows/develop.md)确认行为、实施并验证。

## 按需读取规范

- 改代码书写时读[命名与控制流](../../guidance/writing.md)。调整职责、接口或拆分时读[设计](../../guidance/design.md)。改文件组织、导出或依赖时读[模块](../../guidance/modules.md)。涉及数据、状态、输入、错误、异步或资源时读[边界](../../guidance/boundaries.md)。
- 涉及接口、资源权限、后台任务或有副作用的服务调用时读[后端服务](../../guidance/backend.md)。涉及表结构、SQL、ORM 查询、事务或迁移时读[关系型数据库](../../guidance/database.md)。修改 Python 实现时读 [Python](../../guidance/python.md)。其余技术专项按[规范索引](../../guidance/README.md)选读。
- 选择验证方式时读 [TDD](../../guidance/tdd.md) 和[验证规范](../../guidance/verification.md)，确定失败先行、既有行为刻画或产物检查。明确要求 TDD 却无法执行时，按策略报告并等待调整。
