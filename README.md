<h1 align="center">Praxis</h1>

<p align="center"><em>/ˈpræk.sɪs/</em></p>

<div align="center">

[![CI](https://github.com/onekyuu/praxis/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/onekyuu/praxis/actions/workflows/ci.yml)
[![codecov](https://codecov.io/github/onekyuu/praxis/graph/badge.svg?token=YG383ZZQT4)](https://codecov.io/github/onekyuu/praxis)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)](#手动安装)
[![License MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

Praxis 为 Codex 和 Claude Code 提供开发、调试、审查和验收工作流。它按任务读取工程规范，沿用项目已有的约定，并在交付时说明改了什么、运行了哪些检查。

## 交给 AI 安装

把下面这句话发给能使用本机终端的 AI，将 `<客户端>` 换成 `Codex` 或 `Claude Code`。

> 请按 https://github.com/onekyuu/praxis/blob/main/docs/install.md 为我安装 Praxis，接入 `<客户端>`，并确认插件已启用。

## 手动安装

需要 Node.js 24 或更高版本和 npm。按要接入的客户端准备 CLI：

- **Codex**：建议 Codex CLI 0.163.0 或更高版本，支持 `codex plugin` 的安装、查询和移除命令。
- **Claude Code**：建议 2.1.332 或更高版本，支持用户级插件和原生子代理（subagents）。

首次安装时，先从 npm 安装一次共享 CLI。已有 0.7.2 或更早版本的用户，切换插件来源前请先阅读[旧安装迁移](docs/install.md#发行版开发版与旧安装迁移)。

```sh
npm install --global @onekyuu/praxis
```

按需选择客户端，运行安装命令并确认摘要，再查看状态。

| 客户端      | 安装插件                              | 核对状态                             |
| ----------- | ------------------------------------- | ------------------------------------ |
| Codex       | `praxis install --client codex`       | `praxis status --client codex`       |
| Claude Code | `praxis install --client claude-code` | `praxis status --client claude-code` |

状态显示插件已启用后，在对应客户端新开会话。[完整安装指南](docs/install.md)

## 第一个任务

在一个有未提交改动的项目里打开 Codex 或 Claude Code，输入：

> 审查当前工作区的差异，只给报告。请指出每个问题的位置和触发条件。

要显式调用审查工作流，在 Codex 输入框键入 `$` 并选择 `praxis:review`，在 Claude Code 中输入 `/praxis:review`。

| 任务入口        | 可以这样问                                     |
| --------------- | ---------------------------------------------- |
| `develop`       | 给列表加上分页，沿用项目现有的接口约定。       |
| `debug`         | 复现这个失败的测试，找到原因并修复。           |
| `review`        | 审查当前分支相对 main 的改动，只给报告。       |
| `investigate`   | 帮我熟悉这个仓库，指出登录请求从哪里进入。     |
| `verify`        | 按这三条验收条件检查补丁，列出实际结果。       |
| `setup-project` | 用团队模板初始化这个项目，先给我看文件和命令。 |
| `setup-git`     | 这个仓库以后按功能自动提交，这次先别提交。     |
| `setup-models`  | 为以后的独立审查配置默认模型。                 |

## 常用命令

下表以 Codex 为例。管理 Claude Code 时，将 `--client codex` 换成 `--client claude-code`。

| 命令                              | 用途                          |
| --------------------------------- | ----------------------------- |
| `praxis status --client codex`    | 查看插件版本和 Codex 接入状态 |
| `praxis upgrade --client codex`   | 升级 CLI 并同步已安装的插件   |
| `praxis uninstall --client codex` | 从 Codex 移除插件             |
| `praxis --help`                   | 查看命令与参数                |

替换或卸载插件会清除专用插件目录中的手工修改。自定义文件请保存在该目录之外。

[使用指南](docs/usage.md) · [贡献指南](docs/contributing.md) · [更新记录](CHANGELOG.md) · [MIT 许可证](LICENSE)
