# 使用 Praxis

在 Codex 输入框键入 `$` 选择 Praxis Skill，或在 Claude Code 输入 `/praxis:source-guidance` 或 `/praxis:source-review`。

- **编码指导**。在修改模块前说明准备改动的职责。入口按目标目录的配置和同类实现选择规范，并说明适用理由。
- **源码审查**。指定比较起点和拟交付范围，包含需要审查的新文件。默认交付只读报告。若希望修正发现，请明确允许修改的范围。

两个入口共享[工程规范](../content/guidance/README.md)。模型由 Codex 或 Claude Code 选择。插件升级保留个人 Git 设置。

## 普通请求怎样触发指导和审查

插件启用后，在业务项目目录运行对应客户端的 `praxis status --client codex` 或 `praxis status --client claude-code`，分别查看 Skill 文件、钩子文件和宿主信任或策略状态。两个客户端都需要能从钩子的执行环境运行 Node.js 24 或更高版本。

Codex 需要在 CLI 的 `/hooks` 或 App 的 Hooks 设置中信任 Praxis 的请求开始提醒。Claude Code 需要启用插件，并允许当前会话运行插件钩子。两端均在 `UserPromptSubmit` 提供两个 Skill 的安装路径，由实际写入者在原任务中选读。

例如，输入“修复 src/login.ts”，写入者在首次编辑前核对目标模块生效的约定、直接调用方和适用规范正文。委派时，接手者可以使用交接的正文和本地依据，也可以在动手前自行读取。交付前按最终差异检查本次改动，修正本次引入的明确违规，并对照原发现复查。单独索取指导或只读审查时，直接在会话交付。工具权限和停止时机由宿主管理。

状态为“待信任”时，在 Codex 中审核当前定义；“已禁用”时，检查插件开关及宿主策略。Claude Code 的本地设置可表明 `disableAllHooks` 已开启，但会话和组织策略可能不可见。状态为“未知”时，在当前宿主核实自动触发条件；插件已启用且 Skill 文件齐全时仍可显式调用。若提示缺件，重新运行同客户端的 `praxis install` 可修复同版本安装。[Codex 钩子与信任](https://developers.openai.com/codex/hooks) · [Claude Code 钩子](https://code.claude.com/docs/en/hooks)

## 维护安装

| 操作     | 命令                                     | 何时使用                                       |
| -------- | ---------------------------------------- | ---------------------------------------------- |
| 查看状态 | `praxis status --client codex`           | 比较 CLI 所带版本、本地插件和 Codex 报告的版本 |
| 升级     | `praxis upgrade --client codex`          | 检查稳定版，确认后更新全局 CLI 和已接入的插件  |
| 移除插件 | `praxis uninstall --client codex`        | 检查清除范围，从 Codex 卸载并移除专用目录      |
| 移除命令 | `npm uninstall --global @onekyuu/praxis` | 已卸载插件，还希望移除 CLI 时使用              |

若状态提示钩子文件缺失，重新运行 `praxis install --client codex` 或 `praxis install --client claude-code`，再运行同一客户端的 `status`。同版修复后应显示钩子文件齐全；Codex 信任和 Claude Code 会话策略仍需分别核对。

升级中途失败时，根据输出处理 npm 或 Codex 的错误，再运行 `praxis upgrade --client codex`。CLI 已更新时会继续处理剩余的插件操作。卸载前请保存插件生成目录中的手工修改。

交互命令支持中文、日语和英语。脚本可用 `--lang zh`、`--lang ja` 或 `--lang en` 指定输出语言。非交互安装使用 `praxis install --client codex --yes`，升级和卸载使用 `--yes` 确认操作。

每次操作都必须指定客户端：将上表命令的 `--client codex` 替换为 `--client claude-code` 即可管理 Claude 插件。即使在交互终端中也不会提示选择客户端。`status` 不接受 `--yes`。非交互 `install`、`upgrade` 和 `uninstall` 必须传入 `--yes`。

```sh
praxis upgrade --client claude-code --yes
praxis uninstall --client claude-code --yes
```

升级摘要分别展示共享 CLI 更新和所选插件同步；未安装所选插件时不会顺带安装。若共享 CLI 已更新、插件同步失败，用同一个 `--client` 重试。旧版升级续跑缺少目标客户端时会停止插件同步；Codex 用户运行 `praxis upgrade --client codex` 重新开始。

定向卸载会移除所选客户端的 Praxis 注册和专用插件目录，另一客户端可继续使用。Claude Code 可能保留下载缓存；可用 `claude plugin list --json` 核对当前注册。若其他作用域仍使用 Claude 插件目录，卸载只移除用户级接入，状态会显示文件已保留。后续升级会跳过已卸载的用户级插件。

## 兼容性

安装验证覆盖本机的 Codex 与 Claude Code。具体版本与操作范围见[安装指南](install.md)。其他模型、客户端与平台的源码质量需单独验证。
