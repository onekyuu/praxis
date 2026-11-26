# Praxis for Claude Code

Praxis adds skills for investigating a codebase, developing features, debugging failures, reviewing changes, and verifying results. Each skill loads the engineering guidance relevant to the task.

To use a generated local marketplace, register its directory and install the plugin for your user account:

```sh
claude plugin marketplace add /path/to/marketplace --scope user
claude plugin install praxis@praxis-local --scope user
```

Start a new Claude Code session in your project. Run `/praxis:review` and describe which changes to review, or use `/praxis:investigate` to ask how a particular part of the codebase works.
