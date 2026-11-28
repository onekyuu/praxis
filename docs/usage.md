# 使用 Praxis

在 Codex 输入框键入 `$` 选择 Praxis Skill，或在 Claude Code 输入 `/praxis:source-guidance` 或 `/praxis:source-review`。

- **编码指导**。在修改模块前说明准备改动的职责。入口按目标目录的配置和同类实现选择规范，并说明适用理由。
- **源码审查**。指定比较起点和拟交付范围，包含需要审查的新文件。默认交付只读报告。若希望修正发现，请明确允许修改的范围。

两个入口共享[工程规范](../content/guidance/README.md)。现有的个人 Git 和模型设置随插件升级保留。

## 维护安装

| 操作     | 命令                                     | 何时使用                                       |
| -------- | ---------------------------------------- | ---------------------------------------------- |
| 查看状态 | `praxis status --client codex`           | 比较 CLI 所带版本、本地插件和 Codex 报告的版本 |
| 升级     | `praxis upgrade --client codex`          | 检查稳定版，确认后更新全局 CLI 和已接入的插件  |
| 移除插件 | `praxis uninstall --client codex`        | 检查清除范围，从 Codex 卸载并移除专用目录      |
| 移除命令 | `npm uninstall --global @onekyuu/praxis` | 已卸载插件，还希望移除 CLI 时使用              |

首次从旧来源 `praxis-local` 切换到新版发行包前，先按[旧安装迁移](install.md#发行版开发版与旧安装迁移)处理已接入的客户端。

升级中途失败时，根据输出处理 npm 或 Codex 的错误，再运行 `praxis upgrade --client codex`。CLI 已更新时会继续处理剩余的插件操作。卸载前请保存插件生成目录中的手工修改。长期角色配置会保留，可通过 `praxis role-models inspect --client codex` 查看。

交互命令支持中文、日语和英语。脚本可用 `--lang zh`、`--lang ja` 或 `--lang en` 指定输出语言。非交互安装使用 `praxis install --client codex --yes`，升级和卸载使用 `--yes` 确认操作。

每次操作都必须指定客户端：将上表命令的 `--client codex` 替换为 `--client claude-code` 即可管理 Claude 插件。即使在交互终端中也不会提示选择客户端。`status` 和 `role-models` 不接受 `--yes`；非交互 `install`、`upgrade` 和 `uninstall` 必须传入 `--yes`。

```sh
praxis upgrade --client claude-code --yes
praxis uninstall --client claude-code --yes
praxis role-models inspect --client codex
praxis role-models preview --client codex < request.json
praxis role-models apply --client codex < confirmed-request.json
```

`role-models` 的 `inspect`、`preview` 和 `apply` 都要求显式客户端；预览和应用请求通过标准输入传入 JSON，应用请求包含预览生成的确认摘要。

升级摘要分别展示共享 CLI 更新和所选插件同步；未安装所选插件时不会顺带安装。若共享 CLI 已更新、插件同步失败，用同一个 `--client` 重试。旧版升级续跑缺少目标客户端时会停止插件同步；Codex 用户运行 `praxis upgrade --client codex` 重新开始。

定向卸载保留另一客户端插件及长期角色配置。若其他作用域仍使用 Claude 插件目录，卸载只移除用户级接入，状态会显示文件已保留。后续升级会跳过已卸载的用户级插件。已有角色设置可用对应客户端的 `role-models` CLI 管理。

## 兼容性

安装验证覆盖本机的 Codex 与 Claude Code。具体版本与操作范围见[安装指南](install.md)。其他模型、客户端与平台的源码质量需单独验证。
