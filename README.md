<h1 align="center">Praxis</h1>

<p align="center"><em>/ˈpræk.sɪs/</em></p>

<div align="center">

[![CI](https://github.com/onekyuu/praxis/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/onekyuu/praxis/actions/workflows/ci.yml)
[![codecov](https://codecov.io/github/onekyuu/praxis/graph/badge.svg?token=YG383ZZQT4)](https://codecov.io/github/onekyuu/praxis)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)](#手动安装)
[![License MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

Praxis 为 Codex 和 Claude Code 提供编码指导和源码审查。编辑时根据目标模块选择工程规范与项目范例，审查时在待交付差异里核对写法及维护影响。

## 交给 AI 安装

把下面这句话发给能使用本机终端的 AI，将 `<客户端>` 换成 `Codex` 或 `Claude Code`。

> 请按 https://github.com/onekyuu/praxis/blob/main/docs/install.md 为我安装 Praxis，接入 `<客户端>`，并确认插件已启用。

## 手动安装

需要 Node.js 24 或更高版本和 npm。按要接入的客户端准备 CLI：

- **Codex**：建议 Codex CLI 0.163.0 或更高版本，支持 `codex plugin` 的安装、查询和移除命令。
- **Claude Code**：建议 2.1.332 或更高版本，支持用户级插件。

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

在 Codex 输入框键入 `$` 并选择 `praxis:source-review`，在 Claude Code 中输入 `/praxis:source-review`。

| 入口              | 示例                                                     |
| ----------------- | -------------------------------------------------------- |
| `source-guidance` | 修改这个组件前，找出该目录的约定和可沿用的数据建模方式。 |
| `source-review`   | 审查工作区中拟交付的源码，指出规范依据和维护影响。       |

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
