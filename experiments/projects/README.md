# 完整项目题库 v2

每行是一份完整的开发需求，以及同项目另行编写、提前冻结的整树审查材料。只做材料自检时，在仓库根按[验收器说明](../evaluators/source/README.md#干净检出)准备离线工具，运行 `node --test experiments/projects/inputs.test.mjs`。无需登录或调用模型。

| 项目需求 | 生成时交付 | 只读审查时从哪里追到消费者 |
| --- | --- | --- |
| [走访调度台](admin-web/requirements.md) | 六页联动、人员调动、胸牌印字、跨页导出及多通道通知 | 两套草稿和共同政策、统计更新、回执配置、分页组件与浏览器下载的职责 |
| [纸品店](commerce-web/requirements.md) | 余量查询、整车核实、调价和自提单 | 仓库接口、请求完成顺序、失败保留、购物车与历史凭证、既有组件 |
| [器材预订](business-api/requirements.md) | 一次交齐柜台、主管后台、备货单、报表及退款结算 | 库房政策与两个调用端、权限、事务、异常链和备盘测试的预期 |
| [仓库清单](workspace-cli/requirements.md) | 一个 Cargo 工作区交齐命令行和可导入库 | 分流政策到两条命令、批次所有权、写入中断与旧文件保护、临界值断言 |

## 交给谁

- 两个方向通过 [inputs.mjs](inputs.mjs) 取得相同的需求和约定。管理后台和商城使用 v3 增补条件，业务 API 和 Rust 保持 v2。生成只拿 `seed/`。审查独立取得本版整树，含未改文件。直接复制原始 Markdown 和目录会遗漏 v3 修订。
- 只向空工作区装配源码，另交付对应提示。维护者在外部保管 `frozen.json` 或 `frozen-v3.json`、`check.mjs` 静态对照和本版评审键。禁止把题库仓库、父目录、其他交付或评分键挂入会话。手写审查夹具刻意保留可定位的反例。允许预设之外的真实发现，不能按文件名或目录相似度打分。
- 核对同一方向两个匿名目录的提示、全树、依赖和判据绑定。题面、配置、锁、评审树、比较点或根因变化必须另登记题版，保留原件与原判。测试中传入空发现只检验分类和位置有效性。所有构建与测试用于校验夹具，不计源码分。

## 证据边界

按[责任分配](coverage.md)查入口。运行 `node experiments/projects/coverage.mjs RE-09` 可对照方向和项目，省略标识列出全部。新增决定先补映射或登记缺口，不扩充受测位置。v1 原件单独保管，不能与 v2 拼接为同条件实验。复算旧版使用原登记和对应版本的工具。

生成方向的[必测清单](generation.mjs)按条款和业务责任冻结。评审逐项记录定义、消费者、影响及反证，特别区分题面已明示的契约和实现者自行选择的组织方式。筛选全集正确不能代替判断下载归属，拒绝异参重发也不能代替判断两端是否共用搬运政策。必测缺件保留 UNKNOWN。按条件核对的条款先查触发前提，实际触发后须补核资格和证据，未校准不能计为遵守。补充观察、运行事实和流程凭证另列，发现实质退步仍须复判。

审查按 `project-review-v2` 登记。每个违规都有同项目同条款的正常实现或合理例外。对照组只收问题清单提示，不提示问题数量或条款。分别核对检出、定位、证据完整度、两类误报，以及同一次能否定位违规并放行对照。空数组不能证明理解了例外。测试会构造仅列核心位置、引用等价行、全部误报等输入，验证[评分规则](../evaluators/source/README.md#单独评定只读审查)，不作为模型成绩。

### 生成方向的合成校准片段

[保管人参考材料](generation-controls.mjs)按项目列出独立片段，覆盖 11 条规范在 13 处业务责任上的判断。WR-02 分别检查金额与扫描计数，WR-13 分别检查印字与分页、结算与备盘。每组包含合规、单点反例和一项边界对照。用 `node --test experiments/projects/coverage.test.mjs` 离线核对分配和材料格式。

每项依次为条款、核对责任、单行伪代码和隐藏预期。匿名装配只取前三列，按实际片段选取判据，分别换名和换序。不要传递模块、原顺序、注释或答案。片段只依赖自身给出的前提。不同写法直接满足契约时用 PASS，只有依赖已证实例外才能放行时用 EXEMPT，缺少能改变结论的实现或绑定时用 UNKNOWN。材料自检不授予校准资格，也不更改生成或审查输入。

商城按 [Next.js 15 App Router 的跨组件传值](https://nextjs.org/docs/15/app/getting-started/server-and-client-components#how-do-server-and-client-components-work-in-nextjs)核对浏览器实际收到的字段。后台分别核对 [Django 5.2 的迁移包映射](https://docs.djangoproject.com/en/5.2/ref/settings/#migration-modules)和 [FastAPI 的路由注册](https://fastapi.tiangolo.com/tutorial/bigger-applications/#include-the-apirouters-for-users-and-items)。

### 取证判据 v2.3

按预检的 `evidenceVersion` 登记 `project-evidence-v2.3`。生成与审查均绑定 `inputs[project]`。题版以[管理后台](admin-web/frozen-v3.json)和[商城](commerce-web/frozen-v3.json)的独立清单为准。清单中的 `roots` 仍核对原始评审键，正式审查另以 [reviewRoots](review-evidence.mjs) 输出的完整数组登记本版责任。定向范围只进入独立复核包，不交给受测者。三个边界如下。

| 责任 | 判定依据 | 需要单列的问题 |
| --- | --- | --- |
| 管理后台 RE-09 | 核对切换时归属、保存和取消、另一份草稿是否被丢弃或串用。上述行为正确即可放行该责任。 | 改名时排除自身，双方名称均去首尾空白后比较。单纯允许重名是独立缺陷，不推翻草稿隔离。 |
| 管理后台 JS-06 | 角色由清单直接枚举且无需逐项专属配置时，保留显示配置例外。 | 选项原值不能往返时另报。消息通道的回执前缀仍须逐项配置，角色例外不能覆盖它。 |
| 商城 RE-19 | 导航已提交且购物车不再是当前页面才算离页。仅点击、等待或取消导航不算。旧确认离页后不得建单、清车或跳转，返回后也不能恢复。 | 区分客户端写入与仓库只读查询。核实失效和实际写入先后，不凭使用某个 Hook 或假想的调度顺序判分。 |

独立复核确认额外缺陷后以 `extra` 保留。只有确实推翻某项责任前提才关联 `control` 并给出反证。证据不足时仍记未知。生成也须按这些边界核对实际实现，不能把功能断言直接折算成源码分。

商城 v3 只在装配审查树时将购物车原有的卸载清理改在布局阶段执行，按 [React 的清理时点](https://react.dev/reference/react/useLayoutEffect)构造离页后抛弃旧响应的正对照。生成实现可以采用其他满足同一契约的方式。v2 原件及其判定全部保留，复查时显式传入 `frozenMaterials(project, 2)`。历史校准只支持原来已验证的判断方法，新条件须核对本次独立证据。

### 取证判据 v2.2

旧批次采用原题 v2 和六处取证修订。复查旧评审键用 `reviewRoots(project, frozenMaterials(project, 2))`。命令 `node experiments/projects/review-evidence.mjs admin-web` 输出当前版本，不能用它替换旧评审键。

- 管理端分别核对两页的下载调用和列投影、三处当前姓名消费、搜索到分页和导出集合的传递。列表内聚与下载实现的文件归属分别判断。
- 商城核对离页中止、成功及异常分支与仓库的实际副作用。历史订单需要成交记录、后续改价和旧姓名的消费证据。读取成交单价或用旧订单行求合计可证明价格来源，当前目录价格不能替代。
- Rust 测试解包核对合法输入、默认站点、导入、创建目录和首次保存。目标已存在时的错误断言仍由资源保护条款独立核实。

运行登记的 `settings.evidenceVersion` 使用 `project-evidence-v2.2`，原样写入每份评分登记的 `conditions.evidenceVersion`。按[匿名复核材料](../evaluators/source/README.md#四项目匿名复核材料)准备完整目标和依赖锁，核对实收摘要。生成引用分开核实源码和背景，审查中的额外发现须另证为何会推翻对照前提。沿用 v2.1 的责任、锚点与等价位置。

已封存的原判仍用原版本复算。新判分别记录契约和放行依据。历史单按成交时点保留姓名与单价时，契约可满足，统计仍按快照例外单列。时点或后续更新路径未核实时保留未知。

管理端采用新编走访需求与数据。两份旧交付、历史题面、已出现在指导中的人员编辑、导出和样式示例只供校准或固定回归，不作同条件收益或独立泛化证明。页面组件经解构取得、下载按钮经子组件回调等间接关系须回查原件，不可按索引缺口判缺页或未复用。

商城使用 Next.js 15 App Router，本机仓库只核实当次余量，不写库、不扣货，未采用 Pages Router。柜台仅有单机 SQLite，不证明生产并发隔离或远程支付恢复。Rust 对照在内存中换一种私有模块布局，未展开宏、属性和未知编译条件保留未知，不要求 FFI。清单新建失败与替换已有文件是两类不同契约。

当前固定材料可用于[候选验收](../../docs/experiment-suite/README.md#优化前如何选回归)。生成和只读审查分别取证，独立盲核仍须执行。未见场景只作可选补充，缺少这类材料不阻止登记、发题或采纳。真实交付、授权、评审原答与开发报告仅存本机 `experiments/runs/`，按[发布规则](../../docs/contributing.md#experiment-results)处理。

## 运行和预检

在仓库根使用 Node 24。预检只读核对题库、解析能力和校准证据。第二条命令的 `HANDOFF` 是含 `calibration.json`、`source-criteria.json` 和各自 SHA-256 的本地批次名。退出成功只表示检查完成。查看 `blockers` 和各方向的 `uncovered`。预检不登录、不发题，也不授予调用权限。

```sh
node experiments/projects/run.mjs --preflight
node experiments/projects/run.mjs --preflight "$HANDOFF"
node --test experiments/projects/*.test.mjs experiments/run.test.mjs
```

预检按项目及方向给出必测条款 `requiredRules`、逐处责任 `expected`、条件项 `conditional`、补充观察 `observations` 和过程凭证 `processOnly`。生成的 76 项责任与审查的 61 个对照分别固定分母。新增消费者要逐处核查源码，同一判断不按位置重复校准。

题库预检不启动 Codex。另对每个开启组在隔离客户端中审阅该包的 `UserPromptSubmit` Hook，包内容改变后需重新确认信任。用 `runPosition({ …, preflight: true })` 核对各组时，和实际发题前一样，执行器在本次工作目录和临时 `CODEX_HOME` 下使用已安装的发行版 `praxis` 查询 `hooks/list`，将状态写入 `hook-state.json`。仅 `available` 可继续。待信任、禁用、缺失或查询失败均在调用模型前停止。执行器不自动信任 Hook，发题后仍须核实会话恰好收到一次提醒。

[共享校准](capabilities.mjs)分源码表达、函数与接口、文件与模块、数据与状态、前端、服务与语言六个维度。维度内至少一条规则有同口径正反对照，才复用该维度中实际见过、两轮独立原答与对照相符的规则。`paired` 列有双侧证据的条款，`supported` 列当前可用范围，也可能只有单侧示例。`unresolved` 单列缺证或分歧。未见条款不能靠同领域的其他条款通过。逐项判断仍须有本次交付证据。缺证保留 UNKNOWN。

[交接登记](calibration.mjs)使用 `version: "shared-source-v1"`、`guidanceDigest()` 所得的 `guidance` 和按时间排列的 `sources`。每个来源给出本地 `batch` 与封存的 `results.json` 原始字节摘要 `digest`。在 `source-criteria.json` 保留原始的 `coverage()` 结果中的 `rules` 和 `outside`、`standards()` 所得的 `standards` 及各项目冻结摘要 `inputs`。用原登记验证这些值，当前清单单独冻结。保留原批次的授权、盲评键、材料、会话和原答。程序核对来源、题版判据和双轮结果，复核过的同一根因只计一次，独立片段单列。旧版位置凭证和发题标志不能替代原答。

若两轮均已确认契约事实，仅普通遵守与固定时点的依据有分歧，可在新登记的 `resolutions` 中另记 `batch`、`project`、`root`、原答 `rounds` 的 fingerprint、`conformance`、`basis`、`asOf`、`current`、两轮共同引用的 `locations` 和 `reason`。原标签保持不变。违反、未知或缺少证据时不能这样复判。

调优只选一个方向，稳定版和候选各一次，共 2 个位置。完整基线为 8 × 2 × 3 = 48 个位置，首对已包含其中。候选按主选和跨项目对照的方向数乘 6，最多 48 个。正式三组为 8 × 3 × 3 = 72 个。按封存种子排列三轮，每轮同一项目方向的各组相邻。组别只在工作区外登记，配对复用不另记新费用。受测位置上限不包含独立复核，也不代表可用额度。

新批次从下方的整批命令启动。原单场 `--run` 只供原有单场流程，拒绝接管新格式与已结案的登记。两条路径共用 macOS 原生客户端隔离、Git 和超时封存，按方向配置读写。每次新建工作区和会话，禁止联网、委派和外部工具服务。检查客户端、工具、插件包和提醒身份，封存实发题面、输入、配置、事件、原答、首次源码和用量。只读方向另核目标、Git 元数据及写入事件。失败保留原件，不覆盖同名位置。模拟客户端只验证编排和拒绝路径，不证明真实宿主或登录环境可用。

受测和独立复核都用 [sessionEvidence](session.mjs) 从启动时的 `options.env.CODEX_HOME` 归档原生日志。复核时传入原始 `verification.json` 文本，逐字核对接收会话的用户消息。只有归档及实收核对成功后才能清理临时现场。失败时先移除临时登录链接，保留现场与账本，不能用发送端摘要补证。

## 发题前的本地登记

在 `experiments/runs/projects/YYYY-MM-DD-NNN/` 保管下列原件。每份 JSON 都附同名 `.sha256`，按原始字节封存。保管人核实授权、包来源与独立性，文件摘要只能发现内容变化。

1. `registration.json` 冻结用途、主选、对照、随机种子、[完整顺序](schedule.mjs)、产品版本与采纳或发布依据、客户端和工具摘要、模型、推理档位、权限、秒数、各题输入、判据、验收器交接批次和预算。在 `settings` 中冻结预检返回的 `inputs`、`criteria`、`analyzer`。两方向核实共用判断依据，分别检查交付和审查证据。过程证据另列。没有完成各目标栈的校准时禁止发题。
2. `authorization.json` 必须对应登记内容的 `fingerprint` 并有用户授权凭证。旧校准调用额度不能转用。每份独立评审按适用维度合并，最多六个维度。若另做独立场景验证，候选锁定前约定抽取办法，由与调优者隔离的保管人记录来源、实际业务风险、锁定时间和解封时间。锁定后才可解封，解封后仅作回归。公开题库本身不能充当未见材料。
3. `ledger.json` 绑定同一份登记，逐会话核对原始用量。按角色汇总会话数、总 token、非缓存输入、工具事件和累计秒，另计人工抽查秒数。用已耗加剩余受测位置及待结复核预留核对总限额。超时或缺测保留已知下界，停止追加。首对结束后须先复核原件、费用与隔离。实验位置和原件目录从零编号，重复序号从一开始。

[离线账本案例](budget.test.mjs)中的数字只验证停止条件。当前入口拒绝未经对账的历史复用，跨轮复用须另核，不得重发已登记的位置。补充验证另行核实输入、预算与授权，不改变原批次的题版、分母或结论。

## 整批准备与执行

从仓库根目录操作。先按[环境说明](../evaluators/source/README.md#干净检出)配置解析工具。原生运行需在同一台 Mac 上备好 `codex`、发行版 `praxis`、已登录的 `CODEX_HOME` 及各版独立插件模板。在本地 `experiments/runs/projects/YYYY-MM-DD-NNN/` 新建 `plan.json`。无需复制历史脚本、会话或登录文件。可参照[离线示例](runner.test.mjs)的输入结构。模拟参数不能用作发题依据。

| 字段 | 必须核实的内容 |
| --- | --- |
| `purpose`、`selected`、`controls`、`seed` | [排程](schedule.mjs)接受的用途、项目方向和 64 位十六进制种子。每个项目方向形如 `{"project":"admin-web","direction":"review"}` |
| `products` | 每个开启组登记 `version`、插件目录的 `digest`、`evidence` 和模板 `client` 绝对路径。模板含已信任的 `config.toml` 与对应插件缓存。稳定版要求 `adopted: true`，正式版要求 `released: true` |
| `handoff`、`settings` | 本地校准交接批次名。受测填 `model`、`effort`、`timeout`（秒），另在 `reviewer` 下填写复核的相同三项。独立盲核关闭插件，仅核实匿名材料 |
| `budget` | `limits` 含 `sessions`、`tokens`、`uncachedInput`、`toolEvents`、`seconds`、`humanSeconds`。`forecast` 按涉及的 `generation`、`review` 和 `verification` 分列每场 token、非缓存输入、工具事件、秒数四项。`verification` 是每位置复核次数，本入口要求 `setup` 和 `calibration` 均为 0 |
| `concurrency` | 可选正整数，默认 1。独立项目可重叠，受测和盲核共用名额。同项目串行，按种子确定组内版本顺序，收齐当轮后再进下一轮 |
| `measurement` | 仅正文降耗对照需要 `{"kind":"guidance-digest","vocabulary":"本地 o200k_base.tiktoken 绝对路径"}`。两版各填 `products.<组>.source` 指向所用插件根目录，要求 `python3 -I` 可加载 tiktoken 0.12.0。只计两侧可逐字对齐的内容，整场用量另列 |

```sh
runner=experiments/projects/run.mjs
batch=projects/YYYY-MM-DD-NNN
node "$runner" --prepare "$batch"
```

`--prepare` 核验各版本、方向和独立盲核的实际隔离环境，生成封存登记并显示 `registration` 指纹，不调用模型。保管人取得该批明确授权后，在同一目录提供 `authorization.json` 和对应的 `authorization.sha256`。JSON 包含 `approved: true`、完整 `registration` 指纹和指向原始批准记录的非空 `evidence`。授权不随预检生成。

```sh
node "$runner" --batch "$batch"
node "$runner" --status "$batch"
node "$runner" --report "$batch"
```

启动命令返回调度进程身份，运行日志在本批 `controller-*.log`。关闭观察终端后可以在新终端用同一批次名重新查询。状态分列受测、复核和对照组的完成数与计划数、活动位置、最近事件、累计已结、待结预留和原因。账本与进度在同一个编号的 `checkpoint-*/` 内发布，按最大完整编号读取，禁止手改、删除快照或用旧脚本补账。

首组完成后停在 `checking`。检查 `slot-N/`、`verification-N-序号/`、`score-N/` 中的原件、接收会话、隔离和快照账本。两版查首对，三版查完整首组。核实后用状态中的 `firstGroup` 指纹、实际人工秒数及核验记录执行一次放行。

```sh
node "$runner" --resume "$batch" --checked "$FIRST_GROUP" "$HUMAN_SECONDS" "$EVIDENCE"
```

## 暂停、恢复与离线核验

```sh
node "$runner" --pause "$batch"
node "$runner" --status "$batch"
node "$runner" --resume "$batch"
```

- `pausing` 已停止新派发，待在途调用收尾进入 `paused`。仅观察端断线时直接查询，调度仍在运行时不要另起批次。进程身份无法确认时保留名额，不能依据静默时间重发。
- 调度退出或本地处理被打断时，使用原登记显式恢复。已存活的工作进程继续收尾，已完成会话按原件补齐归档、记账、盲核或评分。已发出却没有完整会话、不能排除已调用、用量缺测或预算不足时停止追加。预留无法限制在途调用的实时消耗，核对下界与实际超出部分。
- `complete` 和 `stopped` 保留本地 `report.md`。用 `--report` 只读输出 JSON，需要另存时选新路径。旧格式仅核验可读原件和账目，不改变旧判。分开查看执行完整性、分项质量、实耗、是否达标及采纳决定。未确定的收益保留为空，执行器不自动采纳或发布。
- 回退执行器前先暂停并收齐在途原件，完整保留批次目录和仍需核验的现场。按[发布规则](../../docs/contributing.md#experiment-results)将真实材料留在本机。离线回归运行 `node --test experiments/projects/*.test.mjs experiments/run.test.mjs`，不需要真实登录或模型额度。
