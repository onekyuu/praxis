# Claude Code 角色模型配置

## 查看能力与当前选择

在当前 Claude Code 会话核对 Agent 工具接受的模型与档位。运行 `praxis role-models inspect --client claude-code` 查看席位。长期偏好在 `~/.local/share/praxis/role-models.json` 的 `claude-code` 分区。用户级原生角色在有效 Claude 配置目录的 `agents/` 下，默认目录为 `~/.claude/agents/`。核对当前会话实际加载的角色及同名覆盖。

在 Claude Code CLI 2.1.332，角色定义可使用完整模型 ID、别名或 `inherit`。非 fork 子代理可按调用指定模型别名和推理档位。核对单次调用、角色定义、环境默认值及父模型，并检查强制统一模型和组织策略。显式持久配置按[配置工作流](setup-models.md)预览并确认。

## 新会话验证

新会话中以获准的角色执行独立任务，用 `/tasks` 中的子代理记录与完成结果核对席位、实际模型和可见档位。使用结构化输出时按 `parent_tool_use_id` 关联子消息与创建调用。记录回退及证据缺口；只有取得与各自产物对应的不同实际模型，才报告多模型执行。
