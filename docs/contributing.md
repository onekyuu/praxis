# 参与开发

使用 Node.js 24 和项目指定的 pnpm 版本，在仓库根目录运行：

```sh
pnpm install --frozen-lockfile
pnpm run format:check .
pnpm typecheck
pnpm build
pnpm test
```

命令行及 Codex 接入逻辑在 `src/`；随插件交付的任务入口、工作流和规范分别在 `content/skills/`、`content/workflows/` 和 `content/guidance/`。修改工作流时，可从对应的任务入口检查使用场景和引用。

`pnpm build` 将 CLI 编译到 `dist/`。`pnpm test` 将测试编译到 `.test-dist/` 再运行。要单独检查安装交互和打包清单，可以传入相对于测试编译目录的 JavaScript 路径：

```sh
pnpm test tests/cli/interactive.test.js tests/cli/noninteractive.test.js
pnpm test tests/packaging/package.test.js
```

提交变更时，请说明用户可观察到的行为和验证结果。[维护者发版说明](releasing.md)
