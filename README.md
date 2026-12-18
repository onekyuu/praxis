<h1 align="center">Praxis</h1>

<p align="center"><em>/ˈpræk.sɪs/</em></p>

<div align="center">

[![CI](https://github.com/onekyuu/praxis/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/onekyuu/praxis/actions/workflows/ci.yml)
[![codecov](https://codecov.io/github/onekyuu/praxis/graph/badge.svg?token=YG383ZZQT4)](https://codecov.io/github/onekyuu/praxis)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)](#manual-installation)
[![License MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**English** · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

</div>

Praxis helps AI coding agents follow coding standards when writing code. It supports Codex, Claude Code, and Pi.

Praxis comes with its own set of coding standards. It guides agents to consult the relevant standards before implementation and review their changes against the same standards afterward. Existing project conventions take precedence where applicable.

> [!IMPORTANT]
> **Codex users must manually trust the Praxis hook to receive automatic reminders on coding requests.**
> Open **Hooks** in the Codex app settings, or enter `/hooks` in the Codex CLI. Find the Praxis `UserPromptSubmit` hook, review it, and mark it as trusted.
>
> From your project directory, run `praxis status --client codex --lang en`. Check that **Hook trust/policy** shows **Available**, then start a new session. If an upgrade changes the status to **Pending trust**, review and trust the hook again.

## Ask an AI to install Praxis

Give the following prompt to an AI with access to your local terminal. Replace `<client>` with `Codex`, `Claude Code`, or `Pi`.

> Follow https://github.com/onekyuu/praxis/blob/main/docs/install.md to install Praxis for me, connect it to `<client>`, and confirm that the plugin is enabled. For Codex, tell me whether I still need to trust the hook manually.

## Manual installation

You need Node.js 24 or later, npm, and the CLI for each client you want to use.

- **Codex** — Codex CLI 0.163.0 or later is recommended. It should support installing, listing, and removing plugins with `codex plugin`.
- **Claude Code** — Claude Code 2.1.332 or later is recommended, with support for user-scoped plugins.
- **Pi** — Pi 1.7.0 or later is recommended. The `pi install` command must support `--no-approve`.

Install the shared Praxis CLI once.

```sh
npm install --global @onekyuu/praxis
```

For each client you use, run the install command, confirm the proposed changes, then check the status.

| Client      | Install the plugin                    | Check the status                     |
| ----------- | ------------------------------------- | ------------------------------------ |
| Codex       | `praxis install --client codex`       | `praxis status --client codex`       |
| Claude Code | `praxis install --client claude-code` | `praxis status --client claude-code` |
| Pi          | `praxis install --client pi`          | `praxis status --client pi`          |

Once the plugin is enabled, you can invoke either skill directly in a new session. For automatic reminders, complete the hook trust step above in Codex, or check that your Claude Code session allows plugin hooks. [Installation guide](docs/install.md)

## Try a review

Open a project with uncommitted changes in Codex or Claude Code and use this prompt.

> Review the changes in my working tree and give me a report. For each finding, show where it occurs and under what conditions it matters.

To invoke the review skill directly, type `$` in the Codex prompt and select `praxis:source-review`, or enter `/praxis:source-review` in Claude Code.

| Skill             | Example request                                                                                                                  |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `source-guidance` | Before I edit this component, identify the conventions that apply in its directory and the data modeling patterns I can reuse.   |
| `source-review`   | Review the source changes I plan to deliver. Cite the applicable conventions and explain the maintenance impact of each finding. |

## Common commands

These examples use Codex. For Claude Code, replace `--client codex` with `--client claude-code`. For Pi, use `--client pi`. Run `upgrade` for each installed client.

| Command                           | Purpose                                                     |
| --------------------------------- | ----------------------------------------------------------- |
| `praxis status --client codex`    | Show the installed plugin version and its status in Codex.  |
| `praxis upgrade --client codex`   | Upgrade the shared CLI and sync the installed Codex plugin. |
| `praxis uninstall --client codex` | Remove the plugin from Codex.                               |
| `praxis --help`                   | List commands and options.                                  |

Replacing or uninstalling a plugin removes manual edits inside its generated directory. Keep your custom files outside that directory.

[Usage guide](docs/usage.md) · [Source code experiments](experiments/README.md) · [Contributing](docs/contributing.md) · [Changelog (Chinese)](CHANGELOG.md) · [MIT License](LICENSE)
