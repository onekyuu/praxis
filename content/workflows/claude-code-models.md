# Claude Code 角色模型配置

## 查看能力与当前选择

运行 `praxis role-models inspect --client claude-code` 查看席位、保存值与原生值；在当前会话通过 `/agents` 核对角色加载、同名遮蔽和实际工具限制。磁盘检查不能证明会话生效。委派前按下面的[原生会话操作](#原生会话操作)核对授权；持久修改仅在明确配置请求下按[配置工作流](setup-models.md)预览并确认。

以 Claude Code CLI 2.1.332 为基线，分别核实下列选择与当前会话接受的组合：

- 普通子代理按单次调用、角色定义、`CLAUDE_CODE_SUBAGENT_MODEL`、父模型的顺序选模。角色定义接受完整模型 ID、别名或 `inherit`，Agent 单次模型参数接受家族别名。环境默认值不会覆盖显式角色模型；同时设置 `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` 时强制使用环境模型，角色模型和单次模型选择不再生效。fork 等继承例外按当前宿主规则核实。[模型选择](https://code.claude.com/docs/en/sub-agents#choose-a-model)
- 非 fork 子代理的单次 `effort` 覆盖角色档位；`CLAUDE_CODE_EFFORT_LEVEL` 仍优先于这两项。档位按模型核实，不能把角色字段可加载当作组合已可执行。[推理档位](https://code.claude.com/docs/en/sub-agents#choose-an-effort-level)
- 组织允许列表、别名解析和运行回退可能替换请求模型。保存值、已应用值与实际模型分别报告；必需模型条件无法满足时按[降级与阻塞规则](multi-model.md#模型要求无法满足)处理。

## 席位与配置范围

| 任务角色      | `primary`            | `alternate`               |
| ------------- | -------------------- | ------------------------- |
| `implement`   | `praxis-implement`   | 仅有主席位                |
| `investigate` | `praxis-investigate` | 仅有主席位                |
| `design`      | `praxis-design`      | `praxis-design-alternate` |
| `review`      | `praxis-review`      | `praxis-review-alternate` |

设计和审查可添加有序席位，名称为 `praxis-<role>-<seat>`。按保存顺序选择，以 `inspect` 返回的 `nativeRole` 为准。每个原生角色对应一个带 `name` 和 `description` 的 Markdown 文件。普通任务只使用已加载且获准的角色，不为解决一次调用而修改长期设置。

长期偏好存于 `~/.local/share/praxis/role-models.json` 的 `clients.claude-code` 分区；其他客户端分区保持原样。用户级原生角色位于 `CLAUDE_CONFIG_DIR` 的 `agents/`，默认是 `~/.claude/agents/`。同一系统用户的多个 Claude 配置根共享一个偏好分区，却各自拥有原生角色目录。预览时列出本次有效根目录；切换根目录后重新 `inspect`，需要同步时重新预览和确认。

同名角色按管理定义、会话 `--agents`、项目、用户、插件的优先级选择。检查已知目录之外，还需核实当前会话与额外目录中的同名定义。发现遮蔽或来源不明时保留文件并报告冲突；用户级文件写入成功不代表当前会话选中了它。清除席位只撤销预览中的 Praxis 偏好和受管模型字段，保留其他内容；插件卸载不会自动删除这些独立配置。[角色作用域](https://code.claude.com/docs/en/sub-agents#choose-the-subagent-scope)

当前会话使用 `--agents` 或 `--add-dir` 时，把已核实的角色名称与额外项目根绝对路径加入 `preview` 请求的顶层 `session`，例如 `"session": {"roleNames": ["praxis-review"], "additionalDirectories": ["/absolute/project"]}`。`roleNames` 用于发现会话定义的同名遮蔽，不是将要创建的席位清单。`apply` 携带相同 `session`、改动、能力证据与预览 `digest`；上下文变化后重新核实、预览并确认。没有该上下文时，磁盘预览只覆盖可读取的作用域；不能把省略字段解释为会话没有遮蔽。单次调用的 `effort` 只传给宿主，不写入这些持久配置请求。

## 原生会话操作

短任务由主会话直接执行并自检，按[编排工作流](orchestration.md)保留必需的独立步骤。需要独立上下文且委派获准时，使用当前会话的 `Agent` 工具，以 `subagent_type` 选择已核实的 `nativeRole`；将目标、工作目录、必读契约、差异基准、允许操作和验收产物显式传入。具体参数以当前工具说明为准。

- 调查、设计和审查使用只读角色；核对允许工具，例如 `Read`、`Grep`、`Glob`。限制通用 `Bash`、写入工具和再次委派能力；仅靠提示中的“只读”不足以落实工具边界。需要运行有写入副作用的检查时，在已授权的隔离位置执行。角色省略 `tools` 会继承工具，不能据此认定只读。插件角色会忽略 `permissionMode`、`hooks`、`mcpServers`，不能把这些字段当作有效权限保障。[工具与权限](https://code.claude.com/docs/en/sub-agents#control-subagent-capabilities)
- 获准的唯一实施者接收逐项可写文件和操作授权，其他角色保持只读。核对实际工具能力没有扩大任务范围。主会话保留现有权限，宿主拒绝时记录原始响应，不通过更换角色或放宽权限绕过。
- 保存子任务标识，按当前宿主工具观察或等待终态，并关联返回报告、实际差异和产物。`/tasks` 可用于人工核对子任务；自动化通过当前工具返回的标识和状态取回结果。超时、进度消息和停止请求不等于已结束；确认终态后才释放名额或移交写入。
- 独立审查在实施者停止写入后检查稳定差异，报告位置、触发条件及证据。主会话核实发现后才修复；修复后重跑受影响检查、锁定新差异，再按原独立性和模型条件复审。旧审查不能证明新差异已通过，修复轮次按[有限修复与复审](orchestration.md#有限修复与复审)计数。
- 必需的独立委派被拒绝、工具缺失或无法落实只读限制时，保留已有产物并暂停依赖步骤，标记阻塞或未验证。可选委派不能执行时，在原授权内自检，并将未执行的独立审查标为未验证。

## 新会话验证

在使用同一配置根的新会话核对 `/agents`，以获准的角色执行对应任务。记录系统、客户端版本、角色席位、父子任务标识、被检差异、请求模型和档位、宿主报告的实际模型和可见档位、结果与证据路径。

交互会话用 `/tasks` 中的子代理记录关联完成结果。自动化可用 `-p --verbose --output-format stream-json --forward-subagent-text`，按 `parent_tool_use_id` 将子消息与父级 Agent 创建调用关联，再核对该子消息的模型字段及产物。只记录宿主确实公开的粒度；档位不可见时单独标记未知。[查看子代理模型](https://code.claude.com/docs/en/sub-agents#check-a-subagents-model)

只有配置、请求参数、父会话模型或成功状态时，实际模型记为未知。记录回退和替代原因；只有取得与各自产物对应的不同实际模型，才报告多模型执行。同模型独立上下文与主会话自检按[执行方式](multi-model.md#回收结果并标注执行方式)分别标注。必需的多模型证据不足时，暂停依赖步骤及通过声明。
