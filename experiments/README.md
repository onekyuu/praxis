# Praxis 开发实验

## 运行过程验收器

将本次实验的清单保存为 `run.json`，在仓库根目录用 Node.js 24 或更新版本运行。第二个参数指定报告目录。

```sh
node experiments/evaluators/process/report.mjs run.json experiments/reports/my-run
```

每次运行在指定目录写入 `process.md` 和 `usage.md`。前者按模块列出正文送达、写入者主动读取、审查及发现处置；后者列出逐笔用量、角色与实际模型小计、整场总量来源及差额。报告中的 `文件:行号` 指向 JSONL 的原始行号，压缩文件指向解压后的相同行号。

### 本场清单

按本场实际情况填写客户端版本、会话 ID、起止时间、日志路径及条款正文。下面是一份清单示例。

```json
{
  "host": "codex",
  "version": "sample-1",
  "root": "sample-codex",
  "turn": "t1",
  "start": "2026-11-29T00:00:01.000Z",
  "end": "2026-11-29T00:00:19.000Z",
  "logs": ["rollout-sample.jsonl"],
  "modules": [{
    "path": "score.mjs",
    "version": "v1",
    "clauses": [{
      "id": "S1",
      "version": "v1",
      "path": "RULES.md",
      "body": "Keep the score at or above zero."
    }]
  }]
}
```

- `host` 取 `codex` 或 `claude`。`version` 填本次客户端版本，`root` 填原生根会话 ID，`start`、`end` 使用带时区的事件时间。对复用的 Codex 线程可填写 `turn`。结束事件缺失时，报告列出最后可确认的位置。
- `logs` 使用绝对路径或相对于清单的路径。也可指定客户端 `dataDir` 发现本场文件。如果日志中缺少可靠工作目录，可用 `workspace` 填本场项目的绝对路径来区分同名文件。保留 Claude 的 `<根会话>/subagents/agent-*.jsonl` 目录结构与父会话的委派结果。Codex 支持 `.jsonl`、`.jsonl.gz`、`.jsonl.zst`。
- `modules[].path` 使用能区分目标文件的项目路径，`version` 填本场要核对的差异版本或摘要。`clauses` 登记同版条款的 ID、路径和完整预期正文。日志可见正文与同版样本匹配时才能确认送达。预先知道写入者时可填 `modules[].writer`。独立发起的只读审查可设 `reviewOnly: true`。
- 可用 `configuredModel` 登记客户端配置名。`routes` 接受可核查的 `{ "responseId": "…", "model": "…", "ref": "代理记录:行号" }`。仅在同一证据覆盖全场时用 `scope: "run"` 代替 `responseId`。每笔分别展示配置、响应名和实际路由。
- 可选的 `total` 登记整场独立计数，如 `{ "tokens": 60, "complete": true, "basis": "input+output+independent-cache", "ref": "计量记录:行号" }`。这个口径只加一次输入、输出和另列的缓存。填入值和引用前须核实区间和口径；报告同时列出从日志独立计算的小计。父计数器含子项时，用 `inclusiveCounters` 提供 `{ "actor": "父线程", "includes": ["子线程"], "ref": "计数范围证据" }`。

### 过程证据

普通审查意见按原文及位置展示。需要自动核对具体差异与发现处置时，让审查者在助手消息中返回 JSON。例如以下报告覆盖 score.mjs 的 v1，明确列出了发现、诊断和期望修正。

```json
{"type":"review","path":"score.mjs","version":"v1","clauses":["S1"],"findings":[{"id":"F1","clause":"S1","location":"score.mjs:1","diagnosis":"A negative score escapes the lower bound.","replacement":"return Math.max(0, score);"}]}
```

空的 `findings` 表示明确无发现。按发现 ID 跟踪后续的写入者可见消息和成功修改。`recheck` 消息用同一 `path`、`version`、`finding` 和 `outcome`（`passed` 或 `persists`）给出复查结论。`decline` 消息携带具体 `reason` 和可回查的在先证据位置 `basis`。版本或证据缺失时保留未知；普通审查与具名 Skill 启动分别记录。

维护验收器时，运行 `node --test tests/evaluators/process/*.test.mjs`。回归测试在临时目录生成输入和输出，并在结束后清理。

## 历史实验

`evaluators/source-v0` 属于历史源码实验。历史结果见 [F/K 首次交付记录](reports/first-delivery-source-baseline-fk/README.md)和[身份切换校准报告](reports/admin-web-role-navigation-20261128/report.md)。实验材料独立于 Praxis 发布包。
