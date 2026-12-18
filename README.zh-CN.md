<h1 align="center">Praxis</h1>

<p align="center"><em>/ˈpræk.sɪs/</em></p>

<div align="center">

[![CI](https://github.com/onekyuu/praxis/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/onekyuu/praxis/actions/workflows/ci.yml)
[![codecov](https://codecov.io/github/onekyuu/praxis/graph/badge.svg?token=YG383ZZQT4)](https://codecov.io/github/onekyuu/praxis)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)](#手动安装)
[![License MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[English](README.md) · **简体中文** · [日本語](README.ja.md)

</div>

Praxis 是一款帮助 AI 遵循编码规范编写代码的插件，支持 Codex、Claude Code 和 Pi。

Praxis 内置了一套编码规范，引导 AI 在实现前查阅适用的规范，在实现后依据同一套规范审查代码。如果项目已有明确的编码约定，则优先遵循项目约定。

> [!IMPORTANT]
> **Codex 安装后需要手动信任 Praxis 的 hook，普通编码请求才能自动收到提醒。**
> 在 Codex App 中打开 **Hooks** 设置，或在 Codex CLI 中输入 `/hooks`，找到 Praxis 的 `UserPromptSubmit`，审阅后选择信任。
>
> 在项目目录运行 `praxis status --client codex --lang zh`，确认“钩子信任或策略”显示“可用”，然后新开会话。升级后若再次显示“待信任”，请重新审阅并信任该 hook。

## 交给 AI 安装

把下面这句话发给能使用本机终端的 AI，将 `<客户端>` 换成 `Codex`、`Claude Code` 或 `Pi`。

> 请按英文指南 https://github.com/onekyuu/praxis/blob/main/docs/install.md 为我安装 Praxis，接入 `<客户端>`，并确认插件已启用。如果接入 Codex，请告诉我是否还需手动信任 hook。

## 手动安装

需要 Node.js 24 或更高版本和 npm。按要接入的客户端准备 CLI：

- **Codex**：建议 Codex CLI 0.163.0 或更高版本，支持 `codex plugin` 的安装、查询和移除命令。
- **Claude Code**：建议 2.1.332 或更高版本，支持用户级插件。
- **Pi**：建议 Pi 1.7.0 或更高版本，`pi install` 命令需支持 `--no-approve`。

首次安装时，先从 npm 安装一次共享 CLI，再分别接入所需客户端。

```sh
npm install --global @onekyuu/praxis
```

按需选择客户端，运行安装命令并确认摘要，再查看状态。

| 客户端      | 安装插件                              | 核对状态                             |
| ----------- | ------------------------------------- | ------------------------------------ |
| Codex       | `praxis install --client codex`       | `praxis status --client codex`       |
| Claude Code | `praxis install --client claude-code` | `praxis status --client claude-code` |
| Pi          | `praxis install --client pi`          | `praxis status --client pi`          |

状态显示插件已启用后，可在新会话中显式调用两个 skill。要让普通编码请求自动收到提醒，Codex 用户还需完成上方的 hook 信任设置，Claude Code 用户需确认当前会话允许插件运行 hook。[完整安装指南（英文）](docs/install.md)

## 第一个任务

在一个有未提交改动的项目里打开 Codex 或 Claude Code，输入：

> 审查当前工作区的差异，只给报告。请指出每个问题的位置和触发条件。

在 Codex 输入框键入 `$` 并选择 `praxis:source-review`，在 Claude Code 中输入 `/praxis:source-review`。

| 入口              | 示例                                                     |
| ----------------- | -------------------------------------------------------- |
| `source-guidance` | 修改这个组件前，找出该目录的约定和可沿用的数据建模方式。 |
| `source-review`   | 审查工作区中拟交付的源码，指出规范依据和维护影响。       |

## 常用命令

下表以 Codex 为例。管理 Claude Code 时，将 `--client codex` 换成 `--client claude-code`。Pi 使用 `--client pi`。升级时为已安装的客户端分别运行一次 `upgrade`。

| 命令                              | 用途                                   |
| --------------------------------- | -------------------------------------- |
| `praxis status --client codex`    | 查看插件版本和 Codex 接入状态          |
| `praxis upgrade --client codex`   | 升级共享 CLI 并同步已安装的 Codex 插件 |
| `praxis uninstall --client codex` | 从 Codex 移除插件                      |
| `praxis --help`                   | 查看命令与参数                         |

替换或卸载插件会清除专用插件目录中的手工修改。自定义文件请保存在该目录之外。

[使用指南（英文）](docs/usage.md) · [源码对照实验](experiments/README.zh-CN.md) · [贡献指南（英文）](docs/contributing.md) · [更新记录](CHANGELOG.md) · [MIT 许可证](LICENSE)
