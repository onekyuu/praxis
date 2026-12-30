# Praxis 项目现状与决策依据

Praxis 引导 Agent 在写入前查阅适用规范，在交付前按同一版规范审查源码。维护时分别核实产品行为、验收器的判断范围和实验能支持的结论。

| 要回答的问题                 | 从这里开始                        | 再核对                                 |
| ---------------------------- | --------------------------------- | -------------------------------------- |
| 现在支持什么、以前为什么不同 | [产品与版本](#产品与版本)         | 当前源码、发布记录和实际加载的包       |
| 某条规范何时生效             | [工程规范](#工程规范)             | 目标项目的约定、定义、调用与例外       |
| 验收器是否验证过、分数指什么 | [验收器](#验收器)                 | 相应版本的校准范围、原答和逐项判据     |
| 应该用哪些实验作比较         | [实验设计](#实验设计)             | 题版、方向、对照、重复序号、预算与授权 |
| 哪项优化已采纳、为何停止     | [历史决策与交接](#历史决策与交接) | 原目标、实测、采纳决定和撤回记录       |

## 产品与版本

[CLI](../src/cli.ts) 管理安装、状态、升级和卸载。[客户端适配](../src/installation/adapter.ts)把[同一份资源清单](../src/catalog.ts)交给[打包逻辑](../src/hosts/plugin-content.ts)，重写相对链接、标记包版本和正文摘要。共享 CLI 升级后，各客户端的插件仍须[分别同步](usage.md#upgrades-and-removal)。

Codex 和 Claude Code 在 [UserPromptSubmit](../src/hooks/prompt.ts) 时收到提醒，Pi 通过 [before_agent_start](../src/hooks/pi.ts) 加入[同一段提示](../src/hooks/reminder.ts)。提醒给出两个 Skill 的路径。模型和工具权限由客户端管理。要确认某次写入是否按时取得了正文，查[执行证据](experiment-suite/execution.md)，仅凭安装状态或提醒出现无法判断。

核对交付范围时，[规范覆盖测试](../tests/hosts/guidance-coverage.test.ts)和[同归档测试](../tests/packaging/package.test.ts)检查 Codex 与 Claude Code。[Pi 测试](../tests/cli/pi.test.ts)另查扩展提醒、入口和安装生命周期。要确认三端的正文和链接一致，还须逐端核对同一归档生成的文件。

按[版本记录](../CHANGELOG.md)追溯职责变化。0.9.0 将八个工作流收敛为两个源码 Skill，移除角色模型配置。0.10.0 加入 Pi。0.11.0 扩充前端规范与调用证据，0.11.1 更新产品说明。核对某次行为时，区分 Git 检出、[发行与开发安装](install.md#release-and-development-builds)及实验实际加载的包。同一版本号也要核对内容摘要。

## 工程规范

- [写前指导](../content/skills/source-guidance/SKILL.md)由实际写入者执行。按拟改事项查目标目录和调用方，取得适用正文。委派、进入新模块或改变用法时复核依据。
- [源码审查](../content/skills/source-review/SKILL.md)从最终差异和实际消费者独立选规，包含新文件和未改调用方。行为问题要给出可达失败路径，维护问题要说明具体修改代价。独立审查默认只读，普通实现须修正本次明确违规并复查。
- 两个入口共用[索引与十五个主题](../content/guidance/README.md)。按[项目约定与适用范围](../content/guidance/implementation.md)区分正确性、条件性建议与默认值。项目格式配置只决定格式，不能据此推定项目也规定了组件拆分。

[覆盖清单](source-guidance-coverage.md)按 117 个条款编号组织，[实验覆盖索引](experiment-coverage.md#双向覆盖矩阵)按 297 个工程决定追踪适用方向。一个编号可涉及多个决定，同一决定也可引用多条规范。例如从 [M05](../content/guidance/modules.md#m05) 和 [M06](../content/guidance/modules.md#m06) 可追到 [MOD-20](experiment-suite/structure.md#s03-订单取消资格)。用 `node experiments/projects/coverage.mjs MOD-20` 查看它在各项目的生成责任和审查对照。映射数量不代表已测次数或通过率。

## 验收器

源码验收器按[预检清单](../experiments/evaluators/source/README.md#项目实验预检)区分可判范围和证据缺口。写前是否读全、委派是否送达和修正后是否复查需要会话原件，不能从最终源码反推，也不计入源码质量分。

1. **判据能否复用。** [合成校准与历史回放](../experiments/evaluators/source/README.md#逐条款校准)检查反例、合理例外、等价实现、缺证和换序稳定性。四项目的[校准交接](../experiments/projects/calibration.mjs)还要核实原件、判据和两轮独立意见。[资格计算](../experiments/projects/capabilities.mjs)区分有正反对照的条款、可用条款和未决条款。同领域的一条规则通过，不能覆盖尚未观察过的规则。
2. **本次交付是否有据。** [生成评分](../experiments/evaluators/source/README.md#四项目生成评分)沿定义和消费者判断遵守、违反、合理例外、未触发或未知。[只读审查评分](../experiments/evaluators/source/README.md#单独评定只读审查)先由独立复核确认根因，再从同一条原答核对位置。额外发现、普通误报和例外误报分开记录。
3. **比较能说明什么。** [分项指标](experiment-suite/README.md#分项指标)各有分母。根因已识别但缺核心位置记 `MISLOCATED`，核心位置齐全但仍缺其他必要位置记 `LOCATED`，证据齐全才记 `HIT`。核对争议时查[位置匹配](../experiments/evaluators/source/review-score.mjs)和预登记的等价行。完整命中率不能直接回答开发者能否据此完成修复。[版本比较](../experiments/evaluators/source/README.md#比较冻结结果)按项目、方向、轮次和同一责任配对，单列退步与不可比项。

核对版本时分别看[冻结题库](../experiments/projects/inputs.mjs)、[评分登记](../experiments/evaluators/source/evaluate.mjs)和[取证判据](../experiments/projects/README.md#取证判据-v24)。当前管理后台和商城用题版 v3，业务 API 与 Rust 用 v2。生成登记 `project-generation-v1`、审查登记 `project-review-v2`，新批次取证版本为 `project-evidence-v2.4`。复算历史交付先读原登记。新判另存，禁止把不同版本的判定拼成同一批成绩。

改动索引或清单前先核对摘要范围。[校准交接](../experiments/projects/calibration.mjs)包含整个 `content/guidance/` 目录，[评分标准](../experiments/evaluators/source/snapshot.mjs)还绑定包版本、实验覆盖索引和部分正文。即使只改导航，也要核实旧校准还能否复用。

### 验收器维护原则

- **先看哪项决定会出错。** 用历史原件或可复现的失败路径说明误采纳、误拒绝、正常实验无法判定或实际成本损失。新增强制判据前，指出没有它会漏掉的具体缺陷。保留授权、预算、调用隔离和原件完整性保护。
- **先减再加。** 先核实删除重复要求、合并判断或复用已有独立意见能否解决问题。程序核对可确定的事实，独立 AI 只判断必要的语义。不能仅因存在不确定性就增加字段、状态、复核轮次或人工检查。简化不得放过已确认的退步，也不得为改善成绩改动判据。
- **确认正常实验能得出结论。** 设计判据时说明证据从哪里取得、由谁判断、结果如何用于决定。既要核实真实退步会被拒绝，也要核实符合要求的交付能凭正常流程取得的证据通过。必要证据不足时保留未知，无关缺口不阻断已证结论。测试通过或任务勾选不能代替这两方面的验证。

## 实验设计

[四个完整项目](experiment-suite/README.md#四个项目两个方向)覆盖管理后台、商城、业务 API 和 Rust 工作区。每个项目有一份开发需求和一份独立冻结的整树审查材料，构成八个项目方向。审查各组看同一目标树，不使用某组刚生成的答案。功能验收单列，测试源码仍在审查范围内。

- [原专项](../experiments/tasks/README.md)保留开发、理解、接手的历史流程。[五项生成](../experiments/tasks/conformance/README.md)与[六组审查](../experiments/tasks/review/README.md)各题只测指定目标。它们可以保护已知行为，无法证明四个完整项目均无退步。
- [项目排程](../experiments/projects/schedule.mjs)区分小范围调优、首次基线、候选验收和正式发布。登记候选时，`selected` 列主选方向，`controls` 至少包含一个主选项目之外的项目方向。[回归范围](experiment-suite/README.md#优化前如何选回归)按影响和跨领域对照确定。未见场景按需补充。语义判断仍须独立盲核，不能用作者自评替代。
- [预检](../experiments/projects/README.md#运行和预检)检查题版、分析能力和可用校准。核对 `blockers` 与各方向的 `uncovered`。实际发题还须核实[登记、授权和预算](../experiments/projects/README.md#发题前的本地登记)。预检成功或旧批次有余额都不授予新调用权限。

## 历史决策与交接

先查[基线规则](contributing.md#experiment-baselines)和[逐项退步定义](experiment-coverage.md#怎样判断退步)。讨论一项优化时，先说明原来要解决的具体问题、比较的版本和事前指标，再分别核实执行、达标和采纳。总 token 包含缓存时，不能把总量变化当作非缓存输入、费用或等待时间的变化。

本机如有 `experiments/runs/`，先从 `project-history` 目录最近一份 `report.md` 定位原批次，再查交接日期之后的记录。登记说明当时要做什么，原答与逐项判定说明发生了什么，采纳交接或恢复记录说明最终保留了什么。先核实文件内容，不能只凭文件名、任务勾选或最新日期选基线。

本地 OpenSpec 记录方案和停止分支。查旧变更时先确认是否已被替代、是否仅保留历史链接。新检出通常没有这些材料，见[忽略范围](../.gitignore)。缺少原件时仍可用版本记录和当前源码核实产品能力，实验结论注明待核实。公开成绩只查[稳定版报告索引](../experiments/README.zh-CN.md)，遵循[发布规则](contributing.md#experiment-results)。
