# Praxis source code experiments

**English** · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

Each experiment compares two implementations of the same development task. Group A works with Praxis disabled. Group B uses its coding guidance and source review skills. The reports examine how each group organizes code, reuses shared implementations, and uses tokens during development.

## Experiment index

| Task                                                                         | Client and model      | Group A source                               | Group B source                               | Comparison                                                                     |
| ---------------------------------------------------------------------------- | --------------------- | -------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------ |
| Desktop admin interface for an executive scheduling app (React + TypeScript) | Codex · `gpt-6.2-sol` | [`cfa15d8`](evidance/Codex+GPT/a/admin-web/) | [`de8233e`](evidance/Codex+GPT/b/admin-web/) | [Code organization and token usage (Chinese)](reports/Codex+GPT/comparison.md) |

Both groups started from `8ca7241` with the same requirements, mock data, and reasoning effort. The report traces the table, pagination, CSV export, and page styles to their source files. It also gives the token totals and explains how they were counted. Each group produced one implementation, and the Codex client versions differed, so the findings apply to this pair of runs.
