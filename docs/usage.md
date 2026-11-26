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

可以要求「请独立审查这份差异，只交付报告」，也可以指定「请两个不同模型分别审查」。能否委派取决于当前客户端的权限、工具和可用模型。Claude 的独立审查使用只读子代理；修复后重新提供最新差异。若宿主拒绝必需的委派，工作流会暂停等待。

在 Claude Code 输入 `/praxis:setup-models`，选择需要配置的角色。实施和调查各有一个主席位，设计和审查按保存顺序使用多个席位。先核对模型、档位和文件差异，确认后才会写入。仅本次任务需要调整时，在请求中指定；非 fork 子代理可以单次覆盖档位。Codex 使用 `praxis:setup-models`。[角色配置工作流](../content/workflows/setup-models.md) · [Claude 席位与模型规则](../content/workflows/claude-code-models.md)

从目标项目目录运行以下命令可查看当前配置。输出中的 `path` 指向共享偏好文件，`agentsDirectory` 指向有效的 Claude 用户角色目录，默认在 `~/.claude/agents/`。设置了 `CLAUDE_CONFIG_DIR` 时，预览、应用和验证应使用同一个配置根。

```sh
praxis role-models inspect --client claude-code
praxis role-models preview --client claude-code < request.json
praxis role-models apply --client claude-code < confirmed-request.json
```

`request.json` 包含所选席位的 `changes` 和当前会话核实的 `capabilities`。预览会列出字段原值和拟写值。确认后，将返回的 `digest` 加到同一请求中再执行 `apply`。取消可在预览后直接结束。清除选定席位时将 `model` 设为 `null`，按新的预览确认。角色文件被其他程序修改或出现同名遮蔽时，先核对报出的路径，再生成新预览。

新开 Claude 会话后，用 `/agents` 检查角色来源与工具权限。需要验证实际执行模型时，用 `/tasks` 将子任务和产物对应起来。CLI 的 `matched` 表示保存的偏好与原生文件一致；会话的策略、模型替换和环境变量仍可能改变执行结果。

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

定向卸载保留另一客户端插件及长期角色配置。若其他作用域仍使用 Claude 插件目录，卸载只移除用户级接入，状态会显示文件已保留。后续升级会跳过已卸载的用户级插件。角色配置需通过对应 `setup-models` 显式清除。

## 兼容性

仓库记录了 macOS arm64 上 Codex CLI 与桌面 App 的实际使用结果。Linux CI 覆盖项目自动化检查，Linux 和 Windows 上的完整 Codex 接入仍待实机验证。各版本验证过的具体组合见[宿主验收记录](../experiments/reports/phase-4/support.md)和[实验报告](../experiments/README.md)。

在 macOS arm64 上，Claude Code 2.1.332 经 CC Switch 转发至 DeepSeek，已实测普通与显式入口、两个只读席位的独立审查，以及与 Codex 共存时的定向卸载。两个审查席位分别收到委派、执行完成并返回报告。详见 [Claude Code 客户端验收矩阵与席位记录](../experiments/reports/claude-code-deepseek-fe03/README.md)。
