# 安装 Praxis

Praxis CLI 通过 npm 安装一次，Codex 和 Claude Code 的插件分别接入。以下命令在使用对应客户端的本机账号下执行。

## 检查环境

先用 `node --version` 和 `npm --version` 确认 Node.js 为 24 或更高版本，且 npm 可用。再检查所选客户端。

| 客户端      | Praxis 建议版本                                            | 检查方式                                                                                                                         |
| ----------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Codex       | Codex CLI 0.163.0 或更高版本                               | 用 `codex --version` 查看版本。`codex plugin add --help` 应列出安装命令，`codex plugin marketplace add --help` 应包含 `--json`。 |
| Claude Code | Claude Code 2.1.332 或更高版本，支持用户级插件和原生子代理 | 用 `claude --version` 查看版本。`claude plugin install --help` 应包含 `--scope` 和 `--json`，`claude --help` 可查看 `--agents`。 |

Codex CLI 0.163.0 已验证安装、启用状态查询和卸载。Claude Code 2.1.332 已验证用户级插件接入和两个子代理分别完成审查。更早版本能否完成整套流程尚未核实。[Claude Code 验收记录](../experiments/reports/claude-code-deepseek-fe03/README.md)

## 安装共享 CLI

首次安装运行：

```sh
npm install --global @onekyuu/praxis
```

已有安装时，先用下表中的状态命令检查所选客户端。切换旧来源时，先按[迁移说明](#发行版开发版与旧安装迁移)处理，再更新全局 CLI。完成来源迁移后的常规升级见[使用指南](usage.md#维护安装)。

## 接入并核对客户端

| 客户端      | 安装插件                              | 查看安装结果                         | 新会话里调用                         |
| ----------- | ------------------------------------- | ------------------------------------ | ------------------------------------ |
| Codex       | `praxis install --client codex`       | `praxis status --client codex`       | 键入 `$` 并选择 `praxis:investigate` |
| Claude Code | `praxis install --client claude-code` | `praxis status --client claude-code` | 输入 `/praxis:investigate`           |

交互安装会显示目标目录、版本和文件操作。确认后，检查状态输出中的已安装版本和客户端报告的插件版本，两者应一致，且插件应显示已启用。新开会话后，可以询问“这个项目如何运行测试？”。

Codex App 与 Codex CLI 共用同一用户配置时只需接入一次。Claude Code 使用用户级（`user`）安装。需要同时使用两个客户端时，分别执行两行命令。

### 由 AI 执行安装

按用户指定的客户端检查环境和现有安装。用户已授权安装时，可运行 `praxis install --client codex --yes` 或 `praxis install --client claude-code --yes`，随后用同一客户端的 `status` 命令核对结果。如果发现旧来源，先按下节确认迁移顺序。

## 发行版、开发版与旧安装迁移

两个客户端都根据运行的 Praxis CLI 选择来源。从 npm 发行包运行 `praxis` 使用 `praxis@praxis`。在源码仓库执行 `pnpm build` 后，用 `node dist/index.js install --client codex` 或 `node dist/index.js install --client claude-code` 安装开发版 `praxis@praxis-local`。从同一入口执行 `status` 或 `uninstall` 管理对应安装。npm 发行版使用 `upgrade` 更新，开发版从源码构建。两版的技能名称相同，使用时启用需要的一版。

每个客户端在自己的目录下分别使用 `marketplace` 和 `marketplace-local`，各自保存插件和安装记录。启用长期角色配置时，仍沿用该客户端的配置。

**从旧来源切换到支持双来源的发行版时**，先用旧 CLI 卸载已接入的插件，再更新全局 CLI。Praxis 0.7.0–0.7.2 使用 `praxis uninstall --client codex` 或 `praxis uninstall --client claude-code`，两个客户端都已接入时分别执行。0.6.x 及更早版本使用 `praxis uninstall` 移除 Codex 插件。若 Claude 提示其他作用域仍在使用旧来源，先核对并迁移那些安装。更新后，用新版 CLI 对所需客户端分别执行上述安装命令。长期角色配置会保留。

## 安装遇到问题

| 现象                              | 处理方式                                                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| npm 安装成功，终端找不到 `praxis` | 用 `npm prefix --global` 查看全局安装位置，确认其可执行文件目录位于当前终端的 `PATH` 中。                                                   |
| 插件命令或参数不可用              | 按环境表检查当前终端使用的客户端版本和命令帮助。                                                                                            |
| 插件缺少文件或等待接入            | 重新运行对应客户端的安装命令，核对摘要后确认。替换插件会清除专用插件目录中的手工修改和额外文件。                                            |
| 新会话找不到插件                  | Codex 用 `codex plugin list --json`，Claude Code 用 `claude plugin list --json`。核对 Praxis 的来源、版本及启用状态，再重新打开对应客户端。 |

[使用、升级与卸载](usage.md)
