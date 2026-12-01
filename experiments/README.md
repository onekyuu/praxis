# Praxis 开发实验

## 真实项目源码对照

`experiments/reports/` 只收录供用户直接比较的真实项目实现。各组合使用同一项目的相同需求和起始版本。每个组合的 `a/` 存放未启用 Praxis 的实现，`b/` 存放启用 Praxis 的实现；同一组合使用相同客户端和模型。

```text
experiments/reports/
├── Codex+GPT/
│   ├── a/
│   └── b/
└── Claude Code+deepseek/
    ├── a/
    └── b/
```

今后验证 OpenCode 或 Pi Agent 时，在同一级添加对应的客户端与模型组合，并沿用相同的 `a/`、`b/` 结构。

## 运行过程验收器

将本次实验的清单保存为 `run.json`，在仓库根目录用 Node.js 24 或更新版本运行。第二个参数指定报告目录。

```sh
node experiments/evaluators/process/report.mjs run.json .omo/development-reports/my-run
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

### 缓存与费用估算

要在 `usage.md` 中换算金额，在本场清单增加可选的 `pricing`。单位为指定币种每百万 token。下面使用虚构的费率演示字段。

```json
{
  "pricing": {
    "currency": "USD",
    "ref": "实验价表的日期、来源和适用档位",
    "models": {
      "sample-model": { "input": 2, "cacheRead": 0.2, "output": 8 }
    }
  }
}
```

- 默认按已有 `routes` 证据中的实际模型匹配费率。可在 `pricing` 中显式加 `"referenceModel": "sample-model"`，将全场统一折算到该参考模型。这适用于订阅用量及固定价格的 A/B 对照，实际路由仍按原始证据展示。
- `input` 对应普通输入，`cacheRead` 对应命中缓存的输入，`output` 已含计入输出的推理 token。Codex 从总输入中减去缓存读取；如费率单独列有 `cacheWrite`，再将已包含的写入量拆出。Claude 消息中的缓存读写独立于普通输入，出现非零缓存写入时须提供相应的 `cacheWrite`。确认按普通输入价收费的写入可填与 `input` 相同的价格。
- 每笔使用同一份冻结价表，先去重后计费。缺少费率或所需用量拆分时，该笔金额标为未知。报告给出已估笔数及小计；所有记录均可计价、本场证据无缺口且与完整独立总量对账一致时才给整场估算。
- 每组 A/B 使用同币种、同档位、同一份价表，以 B 减 A 得到按相同价格折算的增量。峰谷价格、订阅权益、折扣等可能影响实际支付；实付金额以可对应本场的扣费记录为准。

### 过程证据

普通审查意见按原文及位置展示。需要自动核对具体差异与发现处置时，让审查者在助手消息中返回 JSON。例如以下报告覆盖 score.mjs 的 v1，明确列出了发现、诊断和期望修正。

```json
{"type":"review","path":"score.mjs","version":"v1","clauses":["S1"],"findings":[{"id":"F1","clause":"S1","location":"score.mjs:1","diagnosis":"A negative score escapes the lower bound.","replacement":"return Math.max(0, score);"}]}
```

空的 `findings` 表示明确无发现。按发现 ID 跟踪后续的写入者可见消息和成功修改。`recheck` 消息用同一 `path`、`version`、`finding` 和 `outcome`（`passed` 或 `persists`）给出复查结论。`decline` 消息携带具体 `reason` 和可回查的在先证据位置 `basis`。版本或证据缺失时保留未知；普通审查与具名 Skill 启动分别记录。

维护验收器时，运行 `node --test tests/evaluators/process/*.test.mjs`。回归测试在临时目录生成输入和输出，并在结束后清理。

历史开发实验及本机验收报告可在 `.omo/development-reports/` 查阅。
