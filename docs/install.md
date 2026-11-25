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
praxis install
```

选择界面语言和 Codex，检查摘要里的目标目录、版本和文件操作。确认后，Praxis 将插件注册到本地来源 `praxis-local`。共用同一用户配置的 Codex App 和 CLI 只需接入一次。

### 交给 AI 安装

收到安装请求后，先检查上述环境和现有安装。如果已有 Praxis，运行 `praxis status`，需要升级时使用 `praxis upgrade`。首次安装时可以先运行 `npm view @onekyuu/praxis@latest version --registry=https://registry.npmjs.org` 查询稳定版本，然后用 `npm install --global @onekyuu/praxis@版本号` 安装查询到的版本。

用户已同意接入 Codex 时，可运行 `praxis install --client codex --yes`。这个命令会直接执行摘要中的操作。遇到目录归属冲突时，把冲突路径和原因交给用户核对。

## 确认安装结果

```sh
praxis status
```

核对候选包、本地插件和 Codex 报告的版本，以及插件是否启用。Codex CLI 用户随后启动新会话。桌面用户可退出并重新打开 App，再新建会话。在输入框键入 `$`，选择 `praxis:investigate`，试着询问当前项目如何运行测试。

## 安装遇到问题

| 现象                              | 处理方式                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------- |
| npm 安装成功，终端找不到 `praxis` | 用 `npm prefix --global` 检查全局安装位置，确认其可执行文件目录已加入当前终端的 `PATH`。          |
| `codex plugin --help` 无法运行    | 检查 Codex CLI 是否在 `PATH` 中，并确认安装的版本支持插件命令。                                   |
| 插件缺少文件、版本落后或等待接入  | 再次运行 `praxis install` 并核对摘要。替换会清除专用目录内的手工修改和额外文件。                  |
| Codex 会话中找不到 Praxis         | 运行 `codex plugin list --marketplace praxis-local --json` 查看宿主状态。确认启用后重新打开会话。 |

[使用、升级与卸载](usage.md)
