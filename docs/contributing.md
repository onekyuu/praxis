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

## Experiment results

Keep development, tuning, and regression runs local. Store the report as `experiments/runs/<task>/YYYY-MM-DD-NNN/report.md` alongside the logs, generated code, answers, and scores. This applies even to redacted summaries. Keep these results out of commits, pull requests, release notes, and GitHub attachments. Experiment tasks, reference fixtures, runners, and evaluators can be versioned.

Publish a report only for a stable release. Compare **Praxis disabled**, **the previous stable release**, and **the current stable release** on the same frozen tasks, starting code, client, model, reasoning effort, permissions, time limits, and scoring criteria. For handoff tests, use fresh sessions with Praxis disabled for all three groups. If a group is missing or the conditions differ, keep the report local.

Before publishing, check both version numbers, sample counts, functional and rule checks, handoff results, elapsed time, and token usage. Include failures, regressions, and unknowns. Remove identifying details and local paths. Put only the reviewed comparison in `experiments/reports/vX.Y.Z.md` and link it from the [release comparison index](../experiments/README.md) and its translations. Check the staged diff for raw results and links to local runs. A versioned filename alone does not qualify a report for publication.
