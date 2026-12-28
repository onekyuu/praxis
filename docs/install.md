# Install Praxis

Install the Praxis CLI once with npm, then install the plugin for each client you use. Run the commands under the same account you use for that client.

## Check prerequisites

Run `node --version` and `npm --version`. You need Node.js 24 or later and npm. Check the CLI for your client as well.

| Client      | Recommended version                                    | How to check                                                                                                                       |
| ----------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Codex       | Codex CLI 0.163.0 or later                             | Run `codex --version`. Check that `codex plugin add --help` is available and `codex plugin marketplace add --help` lists `--json`. |
| Claude Code | Claude Code 2.1.332 or later, with user-scoped plugins | Run `claude --version`. Check that `claude plugin install --help` lists both `--scope` and `--json`.                               |
| Pi          | Pi 1.7.0 or later                                      | Run `pi --version` and check that `pi install --help` lists `--no-approve`.                                                        |

## Install the shared CLI

```sh
npm install --global @onekyuu/praxis
```

## Install and verify the plugin

Run the install command for your client. Review the target directory, version, and file changes before confirming. Then run the status command from your project directory.

| Client      | Install                               | Check status                         | Invoke a skill in a new session               |
| ----------- | ------------------------------------- | ------------------------------------ | --------------------------------------------- |
| Codex       | `praxis install --client codex`       | `praxis status --client codex`       | Type `$` and select `praxis:source-guidance`. |
| Claude Code | `praxis install --client claude-code` | `praxis status --client claude-code` | Enter `/praxis:source-guidance`.              |
| Pi          | `praxis install --client pi`          | `praxis status --client pi`          | Enter `/skill:source-guidance`.               |

The installed version should match the plugin version reported by the client, and the plugin should be enabled. The Codex app and CLI share one installation when they use the same user configuration. Claude Code installs the plugin at user scope. For Pi, check the [package registration and session settings](#pi-packages).

> [!IMPORTANT]
> **In Codex, manually trust the Praxis hook to enable automatic reminders.** Open **Hooks** in the app settings or enter `/hooks` in the CLI. Review the Praxis `UserPromptSubmit` hook and mark it as trusted. Run `praxis status --client codex --lang en` in your project and check that **Hook trust/policy** shows **Available**. If an upgrade changes it to **Pending trust**, review the hook again.

In Claude Code, check that the current session allows plugin hooks. Open a new session and try asking which project conventions apply before you edit a module. [How automatic reminders work](usage.md#automatic-reminders)

### Installation by an AI assistant

Check the environment and the current installation for the requested client. Once the user has authorized installation, run the install command from the table above with `--yes`. Run `status` for the same client and tell the user whether they need to trust a hook or reload the session.

## Release and development builds

The CLI entry point determines which plugin installation you manage. The npm release uses `praxis@praxis`. To install the development build, run `pnpm build` in the source checkout, then use `node dist/index.js install --client codex` or `node dist/index.js install --client claude-code`. This registers `praxis@praxis-local`. In Claude Code, `claude plugin details praxis@praxis-local` lists the development plugin's two skills, `source-guidance` and `source-review`.

Use the same CLI entry point for `status` and `uninstall`. Each client keeps its release and development files and installation records in separate `marketplace` and `marketplace-local` directories. Use `praxis upgrade` with the appropriate `--client` for an npm installation. Rebuild from source to update a development installation. The two builds expose the same skill names, so enable the one you intend to use. Upgrades preserve the client's existing Git settings.

## Pi packages

Praxis registers a local package with Pi at user scope. Run `/reload` or start a new Pi session after install or upgrade. Keep the same `PI_CODING_AGENT_DIR` for installation, status, upgrade and removal when using a custom Pi profile. The package contains the two skills, their linked guidelines, and an extension that adds a Praxis section to the system prompt at `before_agent_start`. Project overrides, resource filters, and session flags can affect availability. Use `pi config` to inspect enabled resources.

## Troubleshooting

| Symptom                                                   | What to check                                                                                                                                                       |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| npm installed the CLI, but the shell cannot find `praxis` | Run `npm prefix --global` and check that npm's global executable directory is on your `PATH`.                                                                       |
| A plugin command or option is unavailable                 | Check the client version and command help in the terminal where you run Praxis.                                                                                     |
| Files are missing or the client registration is pending   | Rerun the install command for that client and review the proposed changes. Replacing the generated plugin directory removes manual edits and extra files inside it. |
| The plugin is missing in a new session                    | Run `codex plugin list --json` or `claude plugin list --json`. Check the source, version, and enabled status, then reopen the client.                               |

[Using, upgrading, and uninstalling Praxis](usage.md)
