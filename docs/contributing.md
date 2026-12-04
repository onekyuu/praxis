# Contributing to Praxis

Use Node.js 24 and the pnpm version specified in `package.json`. Run these checks from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm run format:check .
pnpm typecheck
pnpm build
pnpm test
```

The CLI and client integrations live in `src/`. The two skill entry points are in `content/skills/`, and their shared engineering guidelines are in `content/guidance/`. When changing an entry point, check that its references resolve in the generated plugins for both clients. The coverage index maps each rule to the section shipped with the plugin. [Source guidance coverage (Chinese)](source-guidance-coverage.md)

`pnpm build` compiles the CLI to `dist/`. `pnpm test` compiles the tests to `.test-dist/` and runs them there. To run a subset, pass JavaScript paths relative to that directory. These examples cover interactive and non-interactive commands and the package contents.

```sh
pnpm test tests/cli/interactive.test.js tests/cli/noninteractive.test.js
pnpm test tests/packaging/package.test.js
```

Use a single-line commit title in the form `<type>: <summary>`. Choose a type such as `feat`, `fix`, `docs`, or `chore`, then write a short English verb phrase. For example, `docs: clarify commit message format`.

In pull requests, describe the purpose, impact, and verification results. When user-facing behavior changes, explain what a user would observe before and after the change.
