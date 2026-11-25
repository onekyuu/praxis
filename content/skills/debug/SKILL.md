---
name: debug
description: Use when the user wants to reproduce, diagnose, or fix a reported bug, test failure, regression, or slowdown, including 排查报错、功能异常、测试失败、回归和性能问题。
---

# 缺陷修复

当前会话模型从复现证据定位原因。获准修复时再修改并验证原始问题。先读[通用实施要求](../../guidance/implementation.md)，确认诊断或修复范围。获准修复时，在首次写入前选好任务分支，回归验证后按生效的本地提交偏好收尾。

读取[缺陷修复工作流](../../workflows/debug.md)，按授权完成诊断或修复。简单修复由当前模型执行并复验，仍须满足用户或项目的独立审查要求。

## 按需读取规范

- 涉及输入、错误、异步、资源或竞态时读[边界](../../guidance/boundaries.md)。职责或调用契约相关时读[设计](../../guidance/design.md)。组织与依赖相关时读[模块](../../guidance/modules.md)。修改代码前读[书写规范](../../guidance/writing.md)。
- 涉及接口、资源权限、后台任务或有副作用的服务调用时读[后端服务](../../guidance/backend.md)。涉及表结构、SQL、ORM 查询、事务或迁移时读[关系型数据库](../../guidance/database.md)。修改 Python 实现时读 [Python](../../guidance/python.md)。其余技术专项按[规范索引](../../guidance/README.md)选读。
- 建立回归证据前读 [TDD](../../guidance/tdd.md) 和[验证规范](../../guidance/verification.md)。使用同一验收路径确认原症状与修复结果，报告失败和未验证项。
