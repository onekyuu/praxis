# Changelog

## [0.2.2] - 2026-11-21

### 新增

- 新增 `praxis upgrade`。在确认版本与写入范围后，一次更新 npm 全局 CLI，并用新版包同步已接入的 Codex 插件。仅安装 CLI 时只更新 CLI。
- 升级结果分别报告 CLI、本地插件和 Codex 的版本。部分失败后可重新运行升级命令，继续尚未完成的步骤。

### 迁移

- 旧版用户首次使用升级命令前，先运行 `npm install --global @onekyuu/praxis@0.2.2`。需要同步已有 Codex 插件时，再运行 `praxis install`。

## [0.2.1] - 2026-11-21

### 改进

- 开发、缺陷修复和审查后修复在执行获授权的 Git 操作时，优先遵循目标仓库的分支命名和提交约定。共享规范补充默认格式、任务 ID 保留规则及暂存范围检查。

## [0.2.0] - 2026-11-20

### 新增

- 新增 `investigate` 和 `verify` 两个 Skill，支持只读调查和按可复核证据验证交付。
- 为开发、缺陷修复、审查、调查和验证提供统一的单模型工作流，记录步骤状态与验证依据，支持中断后续做。
- 安装和升级前显示预检、将执行的操作及冲突，支持交互和非交互调用。

### 改进

- 安装失败时保留可恢复的文件与明确的下一步。插件已部署时可以只重试 Codex 接入。
- 开发工作流明确核对项目约定、实际调用和验证结果。审查沿实际调用路径核实问题及影响。

## [0.1.1] - 2026-11-19

### 修复

- 为 npm 包设置纯文本描述，修复 GitHub Packages 在包名下显示 README 标题 HTML 的问题。

## [0.1.0] - 2026-11-19

### 新增

- 面向 Coding Agent 客户端提供工程规范和任务 Skill，首版支持接入 Codex App 和 CLI。
- 提供 `develop`、`debug` 和 `review` 三个 Skill，按任务读取相关工程规范。
- 提供 `praxis install`、`praxis status` 和 `praxis uninstall`，用于接入、检查和移除 Codex 插件。
- 支持从私有 GitHub Packages 安装，以及从 GitHub Releases 下载同一版本的安装包。

### 迁移

- npm 包名为 `@onekyuu/praxis`。已全局安装旧测试包的使用者可按 README 中的步骤迁移。
