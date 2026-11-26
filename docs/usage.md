# 使用 Praxis

## 在项目里选择任务

在目标仓库打开 Codex 或 Claude Code，用自然语言描述目标和交付物。也可以键入 `$` 选择 Praxis 的任务入口，再补充上下文。Claude Code 使用 `/praxis:任务入口`。

- **刚接手项目**时，选 `investigate`，询问如何启动、如何测试，以及一个典型请求的调用路径。它会标明查到的文件位置和已核实的命令。
- **修改代码**时，选 `develop` 描述要交付的行为，或选 `debug` 提供失败命令和预期结果。工作流按涉及的语言和模块读取规范，并用项目已有的检查验证改动。
- **审查或验收**时，给 `review` 指定要看的差异，给 `verify` 提供验收条件。希望同时修复审查发现时，在请求中说明允许修改的范围。
- **本地 Git 提交**可以随时通过 `setup-git` 设置用户默认、当前仓库或仅本次任务的偏好。开发与修复会在写入前复用或创建合适的分支。未设置时，首次准备提交才询问。推送前会列出远端、目标分支和全部待推提交，请你确认。[Git 偏好工作流](../content/workflows/setup-git.md)
- **初始化项目**时，选 `setup-project` 并提供模板或技术栈偏好。确认文件和命令预览后再开始生成。

工作中断后，可以在原会话请求继续。在新会话续做时，提供目标、已有改动和最近的检查结果。[工作流索引](../content/workflows/README.md) · [工程规范](../content/guidance/README.md) · [TDD 指南](../content/guidance/tdd.md)

## 独立审查与角色模型

可以要求「请独立审查这份差异，只交付报告」，也可以指定「请两个不同模型分别审查」。能否委派取决于当前 Codex 会话提供的工具、模型和名额。

要为以后保存选择，用 `praxis:setup-models` 选择角色、模型及推理档位，核对配置差异后保存，再启动新会话。用同一入口可以恢复默认配置。只想在本次使用指定模型时，在任务请求中说明即可。[角色配置](../content/workflows/setup-models.md) · [多模型协作](../content/workflows/multi-model.md)

## 维护安装

| 操作     | 命令                                     | 何时使用                                       |
| -------- | ---------------------------------------- | ---------------------------------------------- |
| 查看状态 | `praxis status --client codex`           | 比较 CLI 所带版本、本地插件和 Codex 报告的版本 |
| 升级     | `praxis upgrade --client codex`          | 检查稳定版，确认后更新全局 CLI 和已接入的插件  |
| 移除插件 | `praxis uninstall --client codex`        | 检查清除范围，从 Codex 卸载并移除专用目录      |
| 移除命令 | `npm uninstall --global @onekyuu/praxis` | 已卸载插件，还希望移除 CLI 时使用              |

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

`role-models` 的 `inspect`、`preview` 和 `apply` 都要求显式客户端；预览和应用请求通过标准输入传入 JSON，应用请求包含预览生成的确认摘要。Claude 角色配置适配另行交付；当前安装支持并不等于角色模型配置已可用。

升级摘要分别展示共享 CLI 更新和所选插件同步；未安装所选插件时不会顺带安装。若共享 CLI 已更新、插件同步失败，用同一个 `--client` 重试。旧版升级续跑缺少目标客户端时会停止插件同步；Codex 用户运行 `praxis upgrade --client codex` 重新开始。

定向卸载保留另一客户端插件及长期角色配置。若其他作用域仍使用 Claude 插件目录，卸载只移除用户级接入，状态会显示文件已保留。后续升级会跳过已卸载的用户级插件。角色配置需通过对应 `setup-models` 显式清除。

## 兼容性

仓库记录了 macOS arm64 上 Codex CLI 与桌面 App 的实际使用结果。Linux CI 覆盖项目自动化检查，Linux 和 Windows 上的完整 Codex 接入仍待实机验证。各版本验证过的具体组合见[宿主验收记录](../experiments/reports/phase-4/support.md)和[实验报告](../experiments/README.md)。

Claude Code 2.1.332 的真实宿主、会话编排和多模型验收仍待完成；本阶段自动化覆盖不代表这些能力已通过实机验证。
