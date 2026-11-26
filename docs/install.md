# 安装 Praxis

## 检查环境

在准备使用 Codex 的本机账号下运行以下命令。Node.js 需要 24 或更高版本，Codex CLI 的帮助中应列出插件命令。

```sh
node --version
npm --version
codex plugin --help
```

## 安装并接入 Codex

从公共 npm 安装 CLI，再运行交互式安装：

```sh
npm install --global @onekyuu/praxis
praxis install --client codex
```

选择界面语言，检查摘要里的目标目录、版本和文件操作。确认后，Praxis 将插件注册到本地来源 `praxis-local`。共用同一用户配置的 Codex App 和 CLI 只需接入一次。

### 交给 AI 安装

收到安装请求后，先检查上述环境和现有安装。如果已有 Praxis，运行 `praxis status --client codex`，需要升级时使用 `praxis upgrade --client codex`。首次安装时可以先运行 `npm view @onekyuu/praxis@latest version --registry=https://registry.npmjs.org` 查询稳定版本，然后用 `npm install --global @onekyuu/praxis@版本号` 安装查询到的版本。

用户已同意接入 Codex 时，可运行 `praxis install --client codex --yes`。这个命令会直接执行摘要中的操作。遇到目录归属冲突时，把冲突路径和原因交给用户核对。

## 接入 Claude Code

Claude Code 适配目标为 2.1.332。先检查 `claude --version` 和 `claude plugin --help`，再执行：

```sh
praxis install --client claude-code
praxis status --client claude-code
```

安装使用 Claude 的 user scope，在当前用户下添加本地来源、安装并启用插件。确认状态后新建 Claude 会话，可用 `/praxis:investigate` 检查任务入口。

两个客户端可以同时安装。Codex 保留 `~/.local/share/praxis/codex/marketplace`，Claude 使用 `~/.local/share/praxis/claude-code/marketplace`。命令只操作显式选择的客户端；缺少 `--client`、缺少参数值或传入其他值时，会显示用法并退出，不提示选择客户端，也不访问宿主或写入文件。已有 Codex 安装无需迁移文件，只需给原命令补上 `--client codex`。

无人值守安装需同时传入 `--yes`，例如 `praxis install --client claude-code --yes --lang en`。交互安装保留语言选择和操作确认。

## 确认安装结果

```sh
praxis status --client codex
```

核对候选包、本地插件和 Codex 报告的版本，以及插件是否启用。Codex CLI 用户随后启动新会话。桌面用户可退出并重新打开 App，再新建会话。在输入框键入 `$`，选择 `praxis:investigate`，试着询问当前项目如何运行测试。

## 安装遇到问题

| 现象                              | 处理方式                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------- |
| npm 安装成功，终端找不到 `praxis` | 用 `npm prefix --global` 检查全局安装位置，确认其可执行文件目录已加入当前终端的 `PATH`。          |
| `codex plugin --help` 无法运行    | 检查 Codex CLI 是否在 `PATH` 中，并确认安装的版本支持插件命令。                                   |
| 插件缺少文件、版本落后或等待接入  | 再次运行 `praxis install --client codex` 并核对摘要。替换会清除专用目录内的手工修改和额外文件。   |
| Codex 会话中找不到 Praxis         | 运行 `codex plugin list --marketplace praxis-local --json` 查看宿主状态。确认启用后重新打开会话。 |

[使用、升级与卸载](usage.md)
