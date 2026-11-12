# pstack 功能、实现方式与运行流程分析

研究日期：2026-11-02。对象为 `cursor/plugins/pstack`，固定仓库提交 `ae5650febf4320793844c12c4adaa937f417f8da`，插件版本 `0.15.36`。全部上游源码引用均固定到该提交，避免 `main` 后续变化影响结论。[提交快照](https://github.com/cursor/plugins/commit/ae5650febf4320793844c12c4adaa937f417f8da)；[插件 manifest](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/.cursor-plugin/plugin.json#L1-L31)。

本报告是源码静态研究：读取目录树、技能、playbook、agent、自动化模板和辅助程序，没有安装插件、启动 Cursor 自动化、运行外部脚本、调用 Slack 写入或执行 PR 操作。因此，下文的“流程要求”指文件约定；“代码实现”指能在源码中直接看到的机制；不把它们当作已经实测的运行效果。

## 1. pstack 是什么

pstack 是一套依托 Agent 宿主执行的工程工作方法：以 `/poteto-mode` 组织任务，用工程原则约束设计和代码，用独立角色与实际证据约束审查及交付。它的公开定位是减少代码量、提高质量，并利用不同模型的长处。这属于作者的目标声明，本研究没有测量其收益。[项目定位](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/README.md#L3-L13)；[任务入口](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/SKILL.md#L1-L30)。

其实现可以分成三层：

| 层 | 文件与职责 | 证据性质 |
| --- | --- | --- |
| 宿主装配 | manifest 暴露 `./skills/` 和 `./agents/`，交由 Cursor 加载。 | JSON 元数据，可直接确认。 |
| Agent 工作协议 | Markdown 技能、原则、playbook、角色提示、配置模板；描述何时读哪个文件、委派谁、如何判断完成。 | 执行约定，依赖宿主能力和模型遵循。 |
| 确定性辅助程序 | PR watcher、计划检查器、worktree 审计、决策日志辅助脚本、TLA+ 状态图管线。 | 实际可执行代码，但本次仅阅读。 |

上述区分可由 [manifest](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/.cursor-plugin/plugin.json#L29-L31)、[入口路由与委派约定](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/SKILL.md#L13-L37)、[watcher 主循环](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/scripts/watch-pr/cli.ts#L173-L222) 和 [状态图输出管线](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/statechart/scripts/pipeline.ts#L57-L76)核对。**它既不是纯提示词集合，也不是自带完整调度、权限和持久化引擎的通用工作流平台。** 后半句是架构归纳：长流程明确使用宿主 `Task`、`/loop`、Project tracker/store，而非一个独立的 pstack 服务。[Orchestrate](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/orchestrate.md#L1)；[Autonomous run](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/autonomous-run.md#L1)。

## 2. 功能目录

固定快照中，`pstack/skills/` 下有 **58 个入口**，包括 34 个工作技能和 24 个原则技能；另有 **23 个 playbook、2 个 agent 定义**。Benny 内嵌 **3 个 SKILL.md**，不在 manifest 的普通技能根目录中，所以不能把“共 61 个 SKILL.md”写成“61 个可直接调用的 slash skill”。计数来自固定提交的目录树；入口语义见 [技能根目录](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/.cursor-plugin/plugin.json#L29-L31) 和 [Benny 装配说明](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/skills/setup-benny/SKILL.md#L1)。

### 2.1 34 个工作技能

下表列全普通工作技能。每个名称链接到自己的声明与入口正文，不代表它在安装后无需授权就会自行运行。

| 入口 | 功能与主要产物 |
| --- | --- |
| [/poteto-mode](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/SKILL.md#L1-L30) | 主要任务入口，选择 playbook、分配角色、按步骤加载其他技能。 |
| [/setup-pstack](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/setup-pstack/SKILL.md#L1-L30) | 探测可用模型、选择推理预算与角色映射，写用户级模型规则。 |
| [/poteto-help](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-help/SKILL.md#L1-L30) | 解释安装、入口选择和常见失败，给出下一条可用提示。 |
| [/how](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/how/SKILL.md#L1-L30) | 理解架构、所有权与运行链路；复杂任务由调查者与解释者分工。 |
| [/why](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/why/SKILL.md#L1-L30) | 从代码锚点出发，按可用证据类别调查历史、动机与取舍。 |
| [/teach](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/teach/SKILL.md#L1-L21) | 组合 how 与 why，把一组工作解释成人能理解的说明。 |
| [/architect](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/architect/SKILL.md#L1-L30) | 先写调用示例、类型、签名与模块草图，经多方案比较后填实现。 |
| [/arena](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/arena/SKILL.md#L1-L30) | 多个候选独立产出，跨模型评判，选底稿并移植其他候选的优点。 |
| [/swarm](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/swarm/SKILL.md#L1-L30) | 并行覆盖、比赛或探索，聚合结果；缺失覆盖必须显示为缺口。 |
| [/interrogate](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/interrogate/SKILL.md#L1-L30) | 多视角对抗审查，只保留实际运行证明且经复跑的发现；不直接修复。 |
| [/blast-radius](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/blast-radius/SKILL.md#L1-L30) | 追查 diff 之外的受影响路径，并运行代码证明关键安全前提。 |
| [/figure-it-out](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/figure-it-out/SKILL.md#L1-L30) | 为复杂或无现成 playbook 的任务设计可审计流程，再逐单元实验。 |
| [/tdd](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/tdd/SKILL.md#L1-L30) | 明确要求或存在廉价局部测试时使用失败先行；不要求所有缺陷都硬写测试。 |
| [/benchmark-checklist](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/benchmark-checklist/SKILL.md#L1-L30) | 审查瓶颈、测量有效性、错误、重复性和实际工作量。 |
| [/create-verification-skill](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/create-verification-skill/SKILL.md#L1-L30) | 生成项目专用操作技能、feature map 与辅助脚本，并实跑一条功能路径。 |
| [/maintain-verification-skill](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/maintain-verification-skill/SKILL.md#L1-L30) | 逐功能核对源码，再由协调者实际操作全部功能，修正验证资料。 |
| [/create-formal-verification-skill](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/create-formal-verification-skill/SKILL.md#L1-L30) | 选择关键性质与合适验证工具，生成可复跑且可证明会失败的验证技能。 |
| [/maintain-formal-verification-skill](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/maintain-formal-verification-skill/SKILL.md#L1-L30) | 用覆盖文件及同步提交追踪模型漂移，区分验证过期和真实缺陷。 |
| [/statechart](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/statechart/SKILL.md#L1-L30) | 检查 TLA+ 模型，输出 Mermaid 状态图、规则报告和反例路径。 |
| [/no-comments](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/no-comments/SKILL.md#L1-L24) | 委派 Comment Sicko，审查注释与抑制规则，处理接受的结构问题。 |
| [/typescript-best-practices](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/typescript-best-practices/SKILL.md#L1-L30) | TypeScript 类型、边界与建模规范，附详细模式参考。 |
| [/unslop](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/unslop/SKILL.md#L1-L30) | 修正文风、空话、模板表达和机器化措辞。 |
| [/technical-writing](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/technical-writing/SKILL.md#L1-L30) | 按文档用途组织结构，统一技术写作与指令表达规则。 |
| [/show-me-your-work](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/show-me-your-work/SKILL.md#L1-L30) | 记录追加式 TSV 决策轨迹，并与会话证据及独立审查对照。 |
| [/recall](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/recall/SKILL.md#L1-L30) | 结合本人会话历史、当前状态与共享记录重建工作上下文。 |
| [/reflect](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/reflect/SKILL.md#L1-L30) | 多角度回看本轮会话，分类经验，审批后改进技能，结构性问题进入待办。 |
| [/correct](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/correct/SKILL.md#L1-L30) | 把重复错误优先变成架构、类型、lint 或测试约束，证明它能抓住旧错误。 |
| [/automate-me](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/automate-me/SKILL.md#L1-L30) | 从会话与用户偏好提炼或更新个人 -mode 技能。 |
| [/in-your-own-words](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/in-your-own-words/SKILL.md#L1-L7) | 用自己的话复述用户目标与所解决的问题。 |
| [/sharpen](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/sharpen/SKILL.md#L1-L16) | 深化任务方法和验证要求，交付重写后的提示，不直接执行任务。 |
| [/bro](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/bro/SKILL.md#L1-L7) | 把上一条回复改写为易懂的人话。 |
| [/ketchup](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/ketchup/SKILL.md#L1-L30) | 汇总自用户上条消息以来的变化，说明每个等待用户决定的事项。 |
| [/ketchup-video](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/ketchup-video/SKILL.md#L1-L29) | 把进展做成带字幕的短幻灯视频，待决事项仍用文字列出。 |
| [/make-bot-ui](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/make-bot-ui/SKILL.md#L1-L30) | 生成通过 webhook 唤醒 Grok Bot 的界面，并配置本机托管与 Tailscale。 |

### 2.2 24 个原则技能

原则不是单独后台执行的检查器。入口要求应用某条原则时读完对应 leaf skill，并说明该原则改变了什么决定。它们以场景触发、行为约束和取舍规则发挥作用。[原则加载约定](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/SKILL.md#L39-L80)。

| 类别 | 完整入口清单（共同前缀 `/principle-`） |
| --- | --- |
| 核心与简化 | [laziness-protocol](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-laziness-protocol/SKILL.md#L1-L10)、[foundational-thinking](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-foundational-thinking/SKILL.md#L1-L21)、[redesign-from-first-principles](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-redesign-from-first-principles/SKILL.md#L1-L16)、[attack-the-premise](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-attack-the-premise/SKILL.md#L1-L21)、[subtract-before-you-add](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-subtract-before-you-add/SKILL.md#L1-L18)、[minimize-reader-load](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-minimize-reader-load/SKILL.md#L1-L18)、[outcome-oriented-execution](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-outcome-oriented-execution/SKILL.md#L1-L21)、[experience-first](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-experience-first/SKILL.md#L1-L19)、[exhaust-the-design-space](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-exhaust-the-design-space/SKILL.md#L1-L9)、[build-the-lever](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-build-the-lever/SKILL.md#L1-L23) |
| 架构 | [model-the-domain](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-model-the-domain/SKILL.md#L1-L24)、[boundary-discipline](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-boundary-discipline/SKILL.md#L1-L30)、[type-system-discipline](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-type-system-discipline/SKILL.md#L1-L13)、[make-operations-idempotent](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-make-operations-idempotent/SKILL.md#L1-L22)、[migrate-callers-then-delete-legacy-apis](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-migrate-callers-then-delete-legacy-apis/SKILL.md#L1-L14)、[separate-before-serializing-shared-state](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-separate-before-serializing-shared-state/SKILL.md#L1-L16) |
| 验证 | [prove-it-works](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-prove-it-works/SKILL.md#L1-L22)、[fix-root-causes](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-fix-root-causes/SKILL.md#L1-L21)、[sequence-verifiable-units](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-sequence-verifiable-units/SKILL.md#L1-L17)、[test-behavior-not-implementation](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-test-behavior-not-implementation/SKILL.md#L1-L20)、[explain-the-number](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-explain-the-number/SKILL.md#L1-L18) |
| 协作与改进 | [guard-the-context-window](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-guard-the-context-window/SKILL.md#L1-L12)、[never-block-on-the-human](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-never-block-on-the-human/SKILL.md#L1-L15)、[encode-lessons-in-structure](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/principle-encode-lessons-in-structure/SKILL.md#L1-L11) |

### 2.3 23 个 playbook

playbook 是 `poteto-mode` 读入的任务步骤文件，不是 23 个独立的命令行程序。入口要求先把所选步骤原样放进 todo；跳过的步骤仍保留原因。大型单次任务可转 `figure-it-out`，长期项目转 Orchestrate。[playbook 路由](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/SKILL.md#L122-L150)。

| 任务族 | 全部 playbook |
| --- | --- |
| 理解与诊断 | [investigation](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/investigation.md#L1)、[runtime-forensics](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/runtime-forensics.md#L1)、[trace-forensics](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/trace-forensics.md#L1) |
| 构建与改造 | [feature](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/feature.md#L1)、[bug-fix](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/bug-fix.md#L1)、[perf-issue](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/perf-issue.md#L1)、[hillclimb](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/hillclimb.md#L1)、[refactoring](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/refactoring.md#L1)、[prototype](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/prototype.md#L1)、[visual-parity](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/visual-parity.md#L1) |
| 技能与计划 | [authoring-a-skill](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/authoring-a-skill.md#L1)、[eval](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/eval.md#L1)、[multi-phase-plan](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/multi-phase-plan.md#L1) |
| PR 生命周期 | [opening-a-pr](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/opening-a-pr.md#L1)、[babysit](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/babysit.md#L1)、[shipping](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/shipping.md#L1) |
| 长任务与队列 | [autonomous-run](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/autonomous-run.md#L1)、[orchestrate](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/orchestrate.md#L1)、[autopilot-full](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/autopilot-full.md#L1)、[autopilot-stack](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/autopilot-stack.md#L1) |
| 恢复与清理 | [session-pickup](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/session-pickup.md#L1)、[pause-safely](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/pause-safely.md#L1)、[worktree-cleanup](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/worktree-cleanup.md#L1) |

## 3. 一项任务怎样执行

```mermaid
flowchart TD
    A["用户调用 poteto-mode"] --> B["复述目标，选择 playbook"]
    B --> C["how / why 理解现状与历史"]
    C --> D["architect → arena 比较设计"]
    D --> E["划分所有权与验证条件"]
    E --> F["委派实施，按小单元验证"]
    F --> G["真实界面/命令/API证据"]
    G --> H["必要时 interrogate / swarm 独立检查"]
    H --> I["Opening a PR"]
    I --> J["用户请求跟进时 Babysit 至 merge-ready"]
    J --> K["获得合并授权后 Shipping"]
    K --> L["检查补丁与当前 head，按序合并并回读"]
```

这张图是功能开发与交付路径的归纳，不是每个技能都强制经过的固定状态机。其来源为 [Feature](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/feature.md#L1)、[Opening a PR](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/opening-a-pr.md#L1)、[Babysit](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/babysit.md#L1) 与 [Shipping](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/shipping.md#L1)。

1. **装配与配置。** manifest 提供技能及 agent 根目录。`setup-pstack` 探测会话真实可用的模型，询问推理预算和角色选择，校验后写 `~/.cursor/rules/pstack-models.mdc`，以 `alwaysApply: true` 覆盖默认值。`auto` 与 `inherit-parent` 表示沿用父模型，不是新模型。具体模型名是该版本的默认配置，不能据此断言当前账户有权限。[配置流程](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/setup-pstack/SKILL.md#L7-L78)。
2. **按任务路由。** `poteto-mode` 要求先复述目标，再选步骤；非平凡改动先 `how`，跨函数边界的代码先 `architect`，争议设计进入 `interrogate`。这是一套 Agent 读取并遵循的路由规则，不是源码中的解析器或调度器。[触发映射](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/SKILL.md#L13-L37)。
3. **先决定形状。** `architect` 先理解系统，交给 `arena` 至少两个结构不同的草图，写调用示例、接口、类型与理由。默认选定后直接实施，只有用户主动要求 checkpoint 才暂停确认。[草图与确认流程](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/architect/SKILL.md#L21-L56)。
4. **分工实施。** Feature 要求写四项吞吐检查：前置阻塞、独立工作流、共享状态、最小安全拆分；给代码实施者文件范围、数据结构和成功条件。耦合的一个功能由一个 owner 持有，再由 owner 内部分拆，避免上层把共享修改随意并行化。[实现与所有权](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/feature.md#L3-L21)。
5. **验证和交付。** Feature 要求在对应真实使用界面或命令行上验证；Bug fix 先亲自复现、排除假设、确认运行时机制，修复后在同一入口证明症状消失，便宜局部测试才采用 TDD。单元测试通过不能替代原始症状的验证。[功能验证](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/feature.md#L1)；[缺陷闭环](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/bug-fix.md#L1)；[TDD 适用边界](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/tdd/SKILL.md#L1-L30)。
6. **PR 就绪与合并分开。** 通用 Opening a PR 要求 ready PR；Babysit 根据请求选择 `check/background/threads-only/drive`，且不能自行授权合并。Shipping 需要独立验证者给出 PASS/PASS+NOTES，检查 verdict 是否仍覆盖当前补丁，仅合并从栈底开始连续验证通过的部分。CI green、watcher READY、真正 merged 是三个不同状态。[PR readiness](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/opening-a-pr.md#L24-L30)；[跟进模式与权限](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/babysit.md#L7-L23)；[独立验证和栈合并](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/shipping.md#L1)。

## 4. 多 Agent 与质量门禁怎样组织

**两个具名 agent 的职责不同。** `poteto-agent` 是实施或辅助委派，进入后必须先读取父代理给出的完整 poteto-mode 文件，父会话保留 playbook 和 todo 的所有权。`comment-sicko` 是注释审查角色，判断叙述性注释、抑制规则和需要改造的符号，不承担应用实现。后续 `no-comments` 的父代理还要拒绝越界或错误删除，处理被接受的发现。[poteto-agent](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/agents/poteto-agent.md#L1-L9)；[Comment Sicko](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/agents/comment-sicko.md#L1-L32)；[审查与修复边界](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/no-comments/SKILL.md#L17-L24)。

| 机制 | 解决的问题 | 关键限制 |
| --- | --- | --- |
| Arena | 同一问题的多个候选方案，选择底稿，再融合值得保留的部分。 | 先有评分标准；候选隔离；候选结束后跨模型评判；最终综合产物必须重验。 |
| Swarm | 为同一产物做不同切片的覆盖、探索或竞赛。 | 返回必须包含约定 SHA 和方法；缺失结果重试一次，再记缺口，不能当通过。 |
| Interrogate | 主动尝试破坏代码或设计，寻找具体失败。 | 审查者交出命令、实际输出、期望输出；父代理复跑后才采纳，不做自动修复。 |
| Shipping 验证者 | 防止作者把自己的意图当作事实。 | 写代码者不算独立验证者；绿 CI 和机器人批准不等于真实行为 verdict。 |

来源分别为 [Arena](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/arena/SKILL.md#L1-L30)、[Swarm](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/swarm/SKILL.md#L1-L30)、[Interrogate](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/interrogate/SKILL.md#L1-L30)、[Shipping](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/shipping.md#L1)。

质量控制不只发生在最后一次 review。设计前约束数据结构和边界，实施时逐单元核验，产物完成后运行真实路径，交付时确认 PR head 与证据一致。多阶段计划还规定 unit/live/perf 三类门禁、十条 live lane、trunk 对照与明确的性能失败阈值。这是该 playbook 的高强度策略，不能概括成“所有 pstack 任务一律十个测试 Agent”。[计划验证规则](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/multi-phase-plan.md#L10-L15)。

项目验证技能生成器把上述原则落到具体项目：生成 `verify-<app>`、Launch/Doctor/Drive/Evidence/Cleanup 和 feature map，并要求端到端跑过至少一个功能，清理后证据仍存在。形式化验证生成器则要列清性质、代码覆盖、边界和同步提交，并用真实破坏性变体证明检查能失败；维护技能区分“模型漂移”和“产品缺陷”，不能通过改弱性质来刷绿。[实际操作技能生成](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/create-verification-skill/SKILL.md#L9-L43)；[形式化验证契约](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/create-formal-verification-skill/SKILL.md#L23-L43)；[维护结果分类](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/maintain-formal-verification-skill/SKILL.md#L1-L30)。

## 5. 真正可执行的程序

### 5.1 GitHub PR watcher

`scripts/watch-pr/watch-pr` 是 Bun 入口，调用 bootstrap，再进入 CLI。bootstrap 对 `package.json` 和 `bun.lock` 求摘要，依赖缺失或摘要变化时执行冻结锁文件安装，再重启入口。这意味着第一次运行可能联网、写依赖目录，不是读取 Markdown 就完成安装。[启动入口](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/scripts/watch-pr/watch-pr#L1-L6)；[依赖自举](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/scripts/bootstrap.ts#L19-L62)。

源码拆分为：

- `github.ts`：执行 `gh` 查询、解析远端事实；检查先走 `gh pr checks`，再回退到分页 GraphQL rollup；两个来源都没有可用检查时抛出 `ChecksUnavailable`，不是默认通过。Review threads 也按分页读取。[检查与线程读取](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/scripts/watch-pr/github.ts#L613-L646)。
- `types.ts` 与 `policy.ts`：对事实和结果建模，分类 blocker、waiting、ready、advance、complete 等；队列状态持有 PR 顺序、快照、待执行读取和 sweep 时间。[状态类型](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/scripts/watch-pr/types.ts#L1-L90)；[队列状态与推进](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/scripts/watch-pr/policy.ts#L530-L605)。
- `cli.ts` 与 `render.ts`：选择 single/stack/queued-stack，默认输出 NDJSON，可切换可读格式；默认轮询 60 秒、全栈 sweep 300 秒、超时 0，连续查询失败上限 5。主循环读取、决策、输出和等待，不执行 merge。[参数与主循环](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/scripts/watch-pr/cli.ts#L82-L222)。

Watcher 的 READY 表示当前 GitHub 就绪判断，不能替代独立行为验证，也不是已完成合并。具体 merge、retarget、restack 和回读由 Shipping 的 Agent 流程调用 forge CLI 完成。Watcher 仍是 GitHub 专用；Origin 路径使用 playbook 规定的 `origin pr` 查询。[forge 边界](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/babysit.md#L12-L23)；[合并与回读](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/shipping.md#L5-L10)。

### 5.2 计划检查器

`check-plan.mjs <plan.md>` 用 Node 读取 Markdown，跳过代码围栏中的文风检查，检查标题、规定章节、PR 子块、验证规则文本、十条 lane 编号、截图路径、pass predicate、性能四项与人工 review gate。存在问题退出 1，缺参数退出 2，结构通过退出 0。它是**格式与必填项 lint**，不会打开截图、执行测试或证明 checkbox 的陈述为真。[规则与解析](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/scripts/check-plan.mjs#L1-L104)；[结构检查和退出](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/scripts/check-plan.mjs#L106-L205)。

### 5.3 决策日志与 worktree 审计

`log.sh` 创建 TSV 表头、添加 UTC 时间戳，把 tab/newline/CR 转为空格，并对以 `= + - @` 开头的单元格加引号以避免表格公式解释。它实现的是规范化追加，不会验证 evidence 指针所声称的事实；真实性由 show-me-your-work 的 transcript 对照和跨模型审查负责。[追加脚本](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/show-me-your-work/scripts/log.sh#L1-L42)；[审计责任](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/show-me-your-work/SKILL.md#L49-L79)。

`worktree-audit.sh` 综合磁盘大小、提交年龄、合并关系、dirty 状态、远端分支、PR 状态和近期会话，输出建议 bucket，不删除 worktree。须注意其“read-only audit”是相对于清理动作：实际代码会 best-effort `git fetch` 更新本地 remote refs，也会生成和删除临时文件，因此不是完全无文件系统副作用。[fetch 和外部状态](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/scripts/worktree-audit.sh#L25-L74)；[分类和输出](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/scripts/worktree-audit.sh#L80-L134)。

### 5.4 TLA+ 状态图工具

`statechart` 是最明显的独立算法实现。输入 TLA+ spec/config 和可选 view；SANY 解析模型，TLC 检查性质，前端转换状态图及反例，中间处理组织可达性、标签和区域，后端生成 `chart.mmd`、`report.md`、`tlc.out` 与按规则区分的 TLC 输出。[模型检查流程](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/statechart/scripts/run.ts#L270-L411)；[转换与产物](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/statechart/scripts/pipeline.ts#L1-L76)。

依赖自举使用固定 TLC 1.7.4 及校验和，Java 使用 mise 的 temurin 25，也支持 `TLA2TOOLS`/`JAVA` 覆盖。输出要求新建或空目录，先在临时 staging 中运行 worker，仅符合完成条件时 rename 发布，避免把中断的半成品当正式输出。[依赖版本](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/statechart/scripts/run.ts#L67-L70)；[Java/TLC 准备](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/statechart/scripts/run.ts#L193-L212)；[输出目录与阶段发布](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/statechart/scripts/statechart.ts#L61-L164)。

每发现破坏的规则，工具会移除该规则继续检查其他规则；后续检查有状态上限，未完成的规则要显示为未检查。大图超过 500 个状态时只画错误路径；无错误时可能没有 `chart.mmd`。模型通过只覆盖其边界和假设，不证明生产系统全部正确；当模型描述真实代码时，技能要求把每条错误路径回放到真实代码，不能直接把模型错误等同于产品 bug。[边界、图预算与真实代码回放](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/statechart/SKILL.md#L64-L82)。

## 6. 状态、产物与长期运行

pstack 没有统一的“任务数据库”。不同状态交给不同载体管理：

| 状态 | 载体与恢复方法 | 依据 |
| --- | --- | --- |
| 模型偏好 | 用户级 always-applied rule，重跑 setup 读取并更新。 | [setup-pstack](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/setup-pstack/SKILL.md#L1-L30) |
| 当前任务步骤 | 宿主 todo，按 playbook 更新；正文仍是执行约定。 | [步骤契约](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/SKILL.md#L122-L126) |
| 设计和代码 | 独立候选目录/worktree、分支、小提交、PR；owner 有明确范围。 | [Arena](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/arena/SKILL.md#L1-L30)；[Feature](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/feature.md#L1) |
| 决策轨迹 | `decisions.tsv` 或 `.audit/<slug>.tsv`；追加式，跨会话以 start 行标出所属 run。 | [日志载体](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/show-me-your-work/SKILL.md#L35-L49) |
| 长期项目 | 宿主 Project tracker 的 `notes.md` 与 Project store；事件订阅优先。 | [项目状态](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/orchestrate.md#L3-L23) |
| 自动驾驶队列 | owner 及时 push，root store 记 agent id、状态、停滞预算，定期检查真实副作用。 | [队列状态与监督](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/autopilot-full.md#L8-L23) |
| PR 查询瞬时状态 | watcher 内存 QueueState、查询结果、NDJSON；不是通用跨进程任务存储。 | [QueueState](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/scripts/watch-pr/policy.ts#L530-L605) |
| 暂停和接手 | resume note、现有日志、提交/分支、会话线索，再查询实际状态。 | [Pause safely](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/pause-safely.md#L1)；[Session pickup](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/session-pickup.md#L1) |
| 验证知识 | 项目 verify skill、feature map、形式化覆盖记录与 sync commit。 | [真实操作验证](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/create-verification-skill/SKILL.md#L1-L30)；[模型维护](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/maintain-formal-verification-skill/SKILL.md#L1-L30) |

长期运行有三种不同粒度：Autonomous run 驱动一个可检查 predicate；figure-it-out 为一次复杂工作设计专用阶段；Orchestrate 管长期、多 PR、多 owner 的项目。Autopilot-full 让独立 PR 的 owner 从构建负责到合并，root 持有独立验证权；Autopilot-stack 复用这套流程，但停止在已验证、CI green，交给用户落地。宿主 `/loop`、事件、云环境和 store 才提供实际唤醒及延续能力。[单任务循环](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/autonomous-run.md#L1)；[专用流程](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/figure-it-out/SKILL.md#L1-L30)；[长期项目](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/orchestrate.md#L1)；[全自动队列](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/autopilot-full.md#L1)；[不自动合并的队列](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/autopilot-stack.md#L1)。

## 7. Benny 自动化

Benny 是 dormant pack。安装插件只拿到源文件；需要把整包合并复制到目标仓库的 `.cursor/automations/benny/`，保留用户现有文件，把私有配置放在包外，启用项目级 pstack，验证控制适配器，并通过宿主内置 `automate` 创建两个实际自动化。源目录里没有独立常驻 Slack bot 服务。[安装边界](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/README.md#L1-L23)；[装配和能力检查](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/skills/setup-benny/SKILL.md#L7-L77)。

```mermaid
flowchart LR
    A["Slack 新顶层报告"] --> T["triage-issue-reports"]
    A --> R["reproduce-and-fix-issues 等待"]
    T --> V["可信身份在原线程给出 marker"]
    V --> R
    R --> O["检查是否有人修复 / 是否已有修复"]
    O --> U["真实 UI 重现两次并留证据"]
    U --> G["排除报告误解与等待拒绝窗口"]
    G --> F["满足范围门禁才修复"]
    F --> D["同入口验证后创建 draft PR"]
```

具体职责如下：

- **setup-benny**：检查 Slack、tracker、仓库、控制技能、feature map、模型和时间预算；没有必要能力则不启用 repro。首次创建逐个完成宿主的草稿、批准和编辑器交接；已有自动化不能拿 creation-only 的 automate 当更新 API。[真实自动化创建边界](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/skills/setup-benny/SKILL.md#L175-L245)。
- **triage-issue-reports**：冻结 source channel 与根线程坐标，阅读附件及上下文，区分 bug/performance/feature/question/reroute，检查重复项，仅为明确的新 bug 建 tracker issue，并在同一源线程发布一个 marker verdict。它本身不复现、不修复。[线程与分类约束](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/skills/triage-issue-reports/SKILL.md#L9-L42)；[去重、建单和 marker](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/skills/triage-issue-reports/SKILL.md#L144-L226)。
- **reproduce-and-fix-issues**：只信同一线程中配置好的 triage 身份，先检查已有 owner 或 fix artifact；通过真实 UI 两次复现，审核截图/录像，等待可配置的拒绝窗口，再决定是否进入有限修复。已有修复进入验证分支，不再抢写替代修复。最终只开 **draft PR，绝不合并或部署**。[可信 verdict 与 owner 门禁](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/skills/reproduce-and-fix-issues/SKILL.md#L56-L103)；[复现与修复门禁](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/skills/reproduce-and-fix-issues/SKILL.md#L157-L240)；[交付边界](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/skills/reproduce-and-fix-issues/SKILL.md#L284-L310)。

两条自动化都从同一个报告事件启动，靠受信任的线程 marker 协调，不是 triage 程序直接调用 repro 函数。只有协调者能对外发消息，worker 不获得 Slack token 或写入权限；源线程身份和坐标不明确时停止，不可回退到频道根消息。以上是技能的安全契约，源码目录未提供独立的运行时权限代理来强制它。[两个触发定义](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/skills/setup-benny/SKILL.md#L191-L213)；[对外写入约束](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/skills/reproduce-and-fix-issues/SKILL.md#L13-L54)。

示例配置提供轮询、triage、复现、修复和留存预算，以及 draft-only、禁止 source root posts 和 worker Slack writes 等选项。这是需要用户填写并由 Agent 使用的 YAML 示例，不是已部署的账号或运行参数。Benny 的 draft-only 优先于它自己的交付路径，不能套用普通 Opening a PR 的 ready 规则。[示例配置](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/templates/configuration.example.yaml#L1-L84)。

## 8. 依赖、适配与限制

**宿主是主要依赖。** Markdown 中的 `Task`、todo、`AskQuestion`、`/loop`、模型选择、transcript、Project store、Cursor Automations 不是 pstack 自己实现的服务。`cursor-team-kit` 的 deslop/control-ui/control-cli、内置 create-skill/automate 等也是外部能力，配置文件不会自动赋予它们。[外部技能和工具依赖](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/SKILL.md#L27-L37)；[宿主协调](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/orchestrate.md#L1)；[automate 依赖](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/skills/setup-benny/SKILL.md#L175-L218)。

**Git 与 forge 是交付基础。** 工作流依赖 worktree、分支、提交、rebase、patch-id、push；GitHub 默认使用已认证的 `gh`，可解析仓库的 Origin 可替代部分 PR 操作，明确不要求 Graphite。运行环境提供内置 PR 工具时优先使用它创建和编辑 PR，而 watcher 仍走自己的 GitHub 查询路径。[Git/forge 操作](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/shipping.md#L1)；[内置 PR 工具优先](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/opening-a-pr.md#L24-L30)。

**跨宿主不是原封不动复制。** README 指出 Claude Code 安装的是根目录 `harness/pstack/` 的生成产物。适配表把 Task 映射为 Agent、路径改为 Claude 目录、模型配置改为 `~/.claude/rules/pstack-models.md`；非 Claude 模型退到会话模型并报告，Cursor 专属功能按规则跳过。根目录生成器有 `--check` 分支用于检查生成树一致性。本次没有运行该检查或实测 Claude 适配，不能称其与 Cursor 功能等价。[生成适配说明](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/README.md#L21-L32)；[工具、模型和降级映射](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/docs/harness/claude-code.md#L1-L67)；[生成器检查入口](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/scripts/generate-pstack-harness-trees.mjs#L167-L188)。

风险与适用边界：

1. **提示词门禁仍可能被漏执行。** 只有一部分规则落成 lint/类型/脚本；“必须审查”并不自动成为 forge branch protection。本报告没有证明 Agent 在真实任务中始终遵循它。
2. **模型和并行预算取决于环境。** 角色配置会校验可用 slug，arena 也写有降级和缺席规则；跨模型意见一致不能当数学证明，缺席需报告。[模型校验](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/setup-pstack/SKILL.md#L1-L30)；[降级规则](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/arena/SKILL.md#L1-L30)。
3. **安全边界需要结合用户授权和宿主政策。** poteto-mode 的默认自治允许较多外部动作，但不可逆写入要求暂停；具体 playbook 还可能加更严格门禁。例如 Babysit 不含合并授权，Benny 只能 draft PR。本研究只是解释这些规则，没有授予或执行它们。[自治约定](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/SKILL.md#L82-L90)；[合并授权边界](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/poteto-mode/playbooks/babysit.md#L1)；[Benny 限制](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/skills/reproduce-and-fix-issues/SKILL.md#L1)。
4. **真实操作与形式化验证各有范围。** live proof 依赖正确账号、环境和控制适配器；TLA+ 通过覆盖的是模型及其状态边界。缺少控制能力、证据路径不成立或规则未检查，都不能写成通过。[操作与证据](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/create-verification-skill/SKILL.md#L1-L30)；[模型边界](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/statechart/SKILL.md#L1-L30)。
5. **已有日志和测试文件不能代替本次验证。** 此快照包含测试代码与 fixtures；本报告不引用它们的历史输出宣称当前环境通过。本次完成的是可追溯源码分析，运行效果仍需要在目标宿主和真实任务中验收。

## 9. 对 Praxis 的参考意义

Praxis 当前规划已经明确：第一阶段由当前模型按规范实施和自检，不提供独立子 Agent 审查与自动修复；后续阶段再加入工作流、独立上下文及多模型。这个边界与 pstack 的“规范、委派、辅助程序”分层相容，但不能把只写了技能文件当作已实现全部 pstack 能力。依据为本地 [分阶段方案](../superpower/implementation.md#1-pstack-如何控制代码生成质量) 和 [阶段总览](../superpower/implementation.md#2-阶段总览)。

| pstack 机制 | 可借鉴到 Praxis 的层次 |
| --- | --- |
| 原则、类型/边界/范围/证据纪律 | 第一阶段共享规范，由 develop/debug/review 等任务入口按需引用。 |
| playbook、任务路由、步骤状态 | 第二阶段单模型工作流，先明确每步输入、产物与停止条件。 |
| poteto-agent、swarm、独立验证者 | 第三阶段宿主内委派与独立上下文验证。 |
| setup-pstack、arena、interrogate 的模型分工 | 第四阶段角色配置、多模型比较、能力缺失与降级报告。 |
| 跨宿主生成和映射层 | 第五阶段客户端适配；每个宿主分别验证加载与实际行为。 |
| 项目专用 verification skill 与 feature map | 可跨阶段作为真实验收方法，不应把所有验证能力延后到最后。 |

这张表是对应关系分析，不修改现有阶段方案，也不证明这些后续能力已经落地。Praxis 的当前边界以 [implementation.md 的第一阶段说明](../superpower/implementation.md#3-第一阶段工程规范代码规范与-skills) 为准。

