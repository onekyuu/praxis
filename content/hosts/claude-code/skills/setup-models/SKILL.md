---
name: setup-models
description: Use when the user explicitly asks to inspect, save, change or clear a persistent Praxis role model or effort in Claude Code, including 查看、配置或清除长期角色模型。
---

# 配置角色模型

用户可通过 `/praxis:setup-models` 或明确的配置请求启动。按[角色模型配置工作流](../../../../workflows/setup-models.md)运行 `praxis role-models inspect --client claude-code`：查看请求只读返回；保存、更新或清除时，通过工作流的 `preview` 展示席位、字段和文件差异，等用户确认当前预览后，将其 `digest` 与同一请求交给 `apply`，再回读核对。读取[宿主配置说明](../../../../workflows/claude-code-models.md)区分共享偏好、原生目录和实际会话证据。

普通开发、调查或审查请求只读取适用选择，保持长期偏好原样。仅为本次任务指定模型时，采用临时选择；配置写入不会证明新会话实际使用了该模型。
