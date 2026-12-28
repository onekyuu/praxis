# Use Praxis

In Codex, type `$` and select a Praxis skill. In Claude Code, enter `/praxis:source-guidance` or `/praxis:source-review`.

- **Coding guidance.** Describe what you plan to change in the module. The skill checks the configuration and comparable code in the target directory, then explains which conventions apply and why.
- **Source review.** Specify the comparison baseline and the files you intend to deliver, including new files. A review request produces a read-only report by default. If you also want fixes, specify which changes the reviewer may make.

In Pi, use `/skill:source-guidance` or `/skill:source-review`. Use `praxis status --client pi` to check registration and installed files. Use `/reload` for an existing session.

Both skills use the same engineering guidelines. The client selects the model and manages tool permissions and when the agent stops. [Engineering guidelines (Chinese)](../content/guidance/README.md)

## Automatic reminders

From your project directory, run `praxis status --client codex` or `praxis status --client claude-code`. The output shows whether the skills and hooks are installed and what Praxis can verify about hook trust or policy. Node.js 24 or later must be available in the environment that runs the hook.

- **Codex.** Review and trust the Praxis `UserPromptSubmit` hook under **Hooks** in the app settings or through `/hooks` in the CLI.
- **Claude Code.** Enable the plugin and allow plugin hooks in the current session.
- **Pi.** Keep the Praxis extension enabled in `pi config` and reload the session. The user package registration and file checks do not establish the active session’s extension policy.

Codex and Claude Code receive the paths to both skills through the `UserPromptSubmit` hook. In Pi, the extension adds the same reminder to the system prompt at `before_agent_start`.

For example, if you ask the agent to fix `src/login.ts`, the agent making the edit checks the applicable conventions, reads the relevant rule sections, and looks at direct callers before writing. A delegated agent can use the rules and project evidence from the handoff or read them before editing. Before delivery, the agent reviews the final diff, fixes clear violations introduced by the change, and rechecks the affected code. Guidance-only requests and read-only reviews return their findings in the session.

Use the **Hook trust/policy** field to check the reminder. If it shows **Pending trust**, review the current hook in Codex. For **Disabled**, check the plugin settings and client policy. Claude Code settings can show that `disableAllHooks` is enabled, but some session and organization policies are visible only in the client. For **Unknown**, check the settings in the client itself. You can still invoke either skill directly when the plugin is enabled and its skill files are present. [Codex hooks and trust](https://developers.openai.com/codex/hooks) · [Claude Code hooks](https://code.claude.com/docs/en/hooks)

## Manage an installation

Specify `--client codex`, `--client claude-code`, or `--client pi` for each Praxis command below, including interactive use. The examples use Codex.

| Action               | Command                                  | What it does                                                                                                             |
| -------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Check status         | `praxis status --client codex`           | Compare the CLI's candidate version, the installed plugin, and the version reported by Codex.                            |
| Upgrade              | `praxis upgrade --client codex`          | Check the stable release and, after confirmation, update the shared CLI and sync the selected client's installed plugin. |
| Uninstall the plugin | `praxis uninstall --client codex`        | Preview the removal, then unregister the plugin and remove its dedicated directory.                                      |
| Uninstall the CLI    | `npm uninstall --global @onekyuu/praxis` | Remove the shared CLI after uninstalling the plugins you want to remove.                                                 |

If hook files are missing, rerun `praxis install --client codex` or `praxis install --client claude-code` to repair the current version. Then run `status` for the same client and check both the hook files and the client's trust or policy status.

### Upgrades and removal

The upgrade summary shows the shared CLI update and the plugin sync separately. Run `upgrade` once for each client where you installed Praxis. A client without the plugin stays unregistered. If npm or the client reports an error, resolve it and rerun the upgrade with the same `--client`. This also resumes a pending plugin sync after the CLI has already updated. If an earlier upgrade cannot resume because it has no target client, start the command again with that client specified. Upgrades preserve your existing Git settings.

Keep custom files outside the generated plugin directory. Uninstalling targets only the selected client. Claude Code may retain downloaded files in its cache. Use `claude plugin list --json` to check its registrations. If another scope uses the same Claude Code plugin directory, Praxis removes the user-scoped registration and reports that it retained the files.

### Non-interactive commands

Use `--yes` with `install`, `upgrade`, and `uninstall` when running non-interactively. The read-only `status` command takes `--client` and an optional language flag. Use `--lang en`, `--lang ja`, or `--lang zh` to select the output language.

```sh
praxis install --client codex --yes
praxis upgrade --client claude-code --yes
praxis uninstall --client claude-code --yes
```

## Compatibility

Installation has been verified with local Codex and Claude Code clients. The [release notes](../CHANGELOG.md) also record a live session check with Pi 1.7.0. See the [installation guide](install.md) for client requirements. Source quality on other models, clients, and platforms needs separate evaluation.
