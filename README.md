<h1 align="center">Praxis</h1>

<p align="center"><em>/ˈpræk.sɪs/</em></p>

<div align="center">

[![CI](https://github.com/onekyuu/praxis/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/onekyuu/praxis/actions/workflows/ci.yml)
[![codecov](https://codecov.io/github/onekyuu/praxis/graph/badge.svg?token=YG383ZZQT4)](https://codecov.io/github/onekyuu/praxis)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)](#快速安装)
[![License MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

Praxis 为 Codex 和 Claude Code 提供开发、调试、审查和验收工作流。它按任务读取工程规范，沿用项目已有的约定，并在交付时说明改了什么、运行了哪些检查。

## 快速安装

需要 Node.js 24 或更高版本、npm，以及所选客户端的 CLI。Codex 需要支持 `codex plugin`；Claude Code 适配目标为 2.1.332。

```sh
npm install --global @onekyuu/praxis
praxis install --client codex
praxis status --client codex
```

第一条命令从 npm 安装 Praxis CLI。运行 `praxis install --client codex` 后，选择界面语言并确认安装摘要。等 `praxis status --client codex` 显示 Codex 已启用插件，再新开一个 Codex 会话。

接入 Claude Code 时使用：

```sh
praxis install --client claude-code
praxis status --client claude-code
```

所有安装、状态、升级、卸载和角色配置命令都必须显式传入 `--client codex` 或 `--client claude-code`，交互模式也不再询问客户端。两端插件使用独立目录，可同时安装；升级共享 CLI 时只同步选中的已安装插件。旧 Codex 安装继续可用，旧命令需要补上 `--client codex`。

也可以把仓库链接和这句话交给能使用本机终端的 AI：

> 请按仓库里的 [安装指南](docs/install.md) 安装 Praxis，接入 Codex，并核对安装结果。

## 第一个任务

在一个有未提交改动的项目里打开 Codex，输入：

> 审查当前工作区的差异，只给报告。请指出每个问题的位置和触发条件。

Codex 可以根据请求选择 `review`。要手动指定入口，在输入框键入 `$` 并选择 `praxis:review`。Claude Code 中使用 `/praxis:review`。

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

| 命令                              | 用途                          |
| --------------------------------- | ----------------------------- |
| `praxis status --client codex`    | 查看插件版本和 Codex 接入状态 |
| `praxis upgrade --client codex`   | 升级 CLI 并同步已安装的插件   |
| `praxis uninstall --client codex` | 从 Codex 移除插件             |
| `praxis --help`                   | 查看命令与参数                |

替换或卸载插件会清除专用插件目录中的手工修改。自定义文件请保存在该目录之外。

[使用指南](docs/usage.md) · [贡献指南](docs/contributing.md) · [更新记录](CHANGELOG.md) · [MIT 许可证](LICENSE)
