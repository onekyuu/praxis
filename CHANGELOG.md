# Changelog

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
