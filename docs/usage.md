# 使用 Praxis

在 Codex 输入框键入 `$` 选择 Praxis Skill，或在 Claude Code 输入 `/praxis:source-guidance` 或 `/praxis:source-review`。

- **编码指导**。在修改模块前说明准备改动的职责。入口按目标目录的配置和同类实现选择规范，并说明适用理由。
- **源码审查**。指定比较起点和拟交付范围，包含需要审查的新文件。默认交付只读报告。若希望修正发现，请明确允许修改的范围。

两个入口共享[工程规范](../content/guidance/README.md)。模型由 Codex 或 Claude Code 选择。插件升级保留个人 Git 设置。

## 普通请求怎样触发指导和审查

插件启用后，在业务项目目录运行对应客户端的 `praxis status --client codex` 或 `praxis status --client claude-code`，分别查看 Skill 文件、钩子文件和宿主信任或策略状态。两个客户端都需要能从钩子的执行环境运行 Node.js 24 或更高版本。

| 客户端      | 启用条件                                                                                              | 自动覆盖                                                                                                                                                              |
| ----------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex       | 在 CLI 的 `/hooks` 或 App 的 Hooks 设置中审核并信任 Praxis 钩子。定义或脚本更新后按宿主提示重新审核。 | 用 `UserPromptSubmit` 关联请求，在 `apply_patch` 前后处理新增、修改、删除及移动涉及的路径。`Stop` 需要续轮时携带一次性标识；支持 `Interrupt` 的版本可关闭被中断任务。 |
| Claude Code | 启用插件，并在允许插件钩子的项目和会话中运行。可在 `/hooks` 查看当前加载的钩子。                      | 跟踪 `Edit`、`Write` 的成功、失败和首次写入者。相同工作区内，`SubagentStart` 关联子任务，`SubagentStop` 回传结果，主请求的 `Stop` 决定是否续轮。                      |

例如，输入“修复 src/login.ts”，首次编辑该目录时会收到一次包含 `source-guidance` 的提醒。写入者取得条款正文和项目依据后重试，宿主继续执行原有权限检查。一个补丁跨目录时会合并提醒。Shell、MCP 等其他写入途径只在结束时核对实际差异；归属或版本无法核实时会列为覆盖缺口。

自动修正需要能从请求中确定写入范围。适配器可识别直接指定单个相对文件的指令；只读审查、问答或范围不明时，可以显式调用 Skill 交付指导或发现。已有请求尚未结束时，可用“新任务：”开始独立请求，或用“补充：”收窄原请求。Claude Code 缺少请求标识或用户中断且没有停止事件时，迟到的子任务不能派发后续动作。

状态为“待信任”时，在 Codex 中审核当前定义；“已禁用”时，检查插件开关及宿主策略。Claude Code 的本地设置可表明 `disableAllHooks` 已开启，但会话和组织策略可能不可见。状态为“未知”时，在当前宿主核实自动触发条件；插件已启用且 Skill 文件齐全时仍可显式调用。若提示缺件，重新运行同客户端的 `praxis install` 可修复同版本安装。[Codex 钩子与信任](https://developers.openai.com/codex/hooks) · [Claude Code 钩子](https://code.claude.com/docs/en/hooks)

## 维护安装

| 操作     | 命令                                     | 何时使用                                       |
| -------- | ---------------------------------------- | ---------------------------------------------- |
| 查看状态 | `praxis status --client codex`           | 比较 CLI 所带版本、本地插件和 Codex 报告的版本 |
| 升级     | `praxis upgrade --client codex`          | 检查稳定版，确认后更新全局 CLI 和已接入的插件  |
| 移除插件 | `praxis uninstall --client codex`        | 检查清除范围，从 Codex 卸载并移除专用目录      |
| 移除命令 | `npm uninstall --global @onekyuu/praxis` | 已卸载插件，还希望移除 CLI 时使用              |

首次从旧来源 `praxis-local` 切换到新版发行包前，先按[旧安装迁移](install.md#发行版开发版与旧安装迁移)处理已接入的客户端。

升级中途失败时，根据输出处理 npm 或 Codex 的错误，再运行 `praxis upgrade --client codex`。CLI 已更新时会继续处理剩余的插件操作。卸载前请保存插件生成目录中的手工修改。

交互命令支持中文、日语和英语。脚本可用 `--lang zh`、`--lang ja` 或 `--lang en` 指定输出语言。非交互安装使用 `praxis install --client codex --yes`，升级和卸载使用 `--yes` 确认操作。

每次操作都必须指定客户端：将上表命令的 `--client codex` 替换为 `--client claude-code` 即可管理 Claude 插件。即使在交互终端中也不会提示选择客户端。`status` 不接受 `--yes`。非交互 `install`、`upgrade` 和 `uninstall` 必须传入 `--yes`。

```sh
praxis upgrade --client claude-code --yes
praxis uninstall --client claude-code --yes
```

升级摘要分别展示共享 CLI 更新和所选插件同步；未安装所选插件时不会顺带安装。若共享 CLI 已更新、插件同步失败，用同一个 `--client` 重试。旧版升级续跑缺少目标客户端时会停止插件同步；Codex 用户运行 `praxis upgrade --client codex` 重新开始。

定向卸载保留另一客户端插件。若其他作用域仍使用 Claude 插件目录，卸载只移除用户级接入，状态会显示文件已保留。后续升级会跳过已卸载的用户级插件。

## 兼容性

安装验证覆盖本机的 Codex 与 Claude Code。具体版本与操作范围见[安装指南](install.md)。其他模型、客户端与平台的源码质量需单独验证。
