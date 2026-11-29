# 参与开发

使用 Node.js 24 和项目指定的 pnpm 版本，在仓库根目录运行：

```sh
pnpm install --frozen-lockfile
pnpm run format:check .
pnpm typecheck
pnpm build
pnpm test
```

命令行及 Codex 接入逻辑在 `src/`；随插件交付的两个入口在 `content/skills/`，共享规范在 `content/guidance/`。修改入口时核对相应的规范引用和宿主生成产物。

`pnpm build` 将 CLI 编译到 `dist/`。`pnpm test` 将测试编译到 `.test-dist/` 再运行。要单独检查安装交互和打包清单，可以传入相对于测试编译目录的 JavaScript 路径：

```sh
pnpm test tests/cli/interactive.test.js tests/cli/noninteractive.test.js
pnpm test tests/packaging/package.test.js
```

提交变更时，commit message 只写一行标题，格式为 `<type>: <summary>`。根据改动选择类型（如 `feat`、`fix`、`docs`、`chore`），用简短的英文动词短语概括改动，例如 `docs: clarify commit message format`。

提交 PR 时，请在描述中说明改动目的、影响和验证结果。涉及用户行为变化时，请说明改动前后的差异。
