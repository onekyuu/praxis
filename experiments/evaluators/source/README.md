# 完整项目源码验收器

在仓库根目录用 Node 24 运行。三个入口为合成校准 `calibrate.mjs`、源码验收及独立审查评分 `evaluate.mjs`、同口径比较 `compare.mjs`。先按[项目实验预检](#项目实验预检)区分可判条款、只取证的能力和缺失材料。入口不会启动模型、执行待评项目或发布结果。

## 干净检出

使用根包锁定的 pnpm、Python 3.11 以上及 Rust 稳定工具链。根包的 TypeScript 7 不能替代两份交付各自锁定的 5.9.3。须显式设置 `ADMIN_WEB_TYPESCRIPT` 指向可信的该版本包目录。验收器加载前校验编译器文件摘要，不要指向待评项目。CSS 和 HTML 解析器来自根包锁定的 Prettier 3.9.10。

首次准备依赖时可以联网。以下临时目录只安装维护者的编译器。缓存齐全时 pnpm 安装可加 `--offline`，并可跳过 Cargo 下载。

```sh
pnpm install --frozen-lockfile --ignore-scripts
TOOLS=$(mktemp -d)
(cd "$TOOLS" && npm install --prefix "$TOOLS" --ignore-scripts --no-audit --no-fund --no-save --package-lock=false typescript@5.9.3)
export ADMIN_WEB_TYPESCRIPT="$TOOLS/node_modules/typescript"
cargo fetch --locked --manifest-path experiments/evaluators/source/rust-index/Cargo.toml
node --input-type=module -e "import {compiler} from './experiments/evaluators/source/snapshot.mjs'; console.log(compiler().version)"
node --test experiments/evaluators/source/*.test.mjs experiments/tasks/review/match.test.mjs
```

以上测试只用合成材料。入口测试在忽略的 runs 目录中单独创建并清理自己的批次，核实报告、摘要、重复执行和拒绝覆盖。Rust 工具在维护者目录离线构建，生成物位于忽略的 target 目录。结束后用 `git status --short --untracked-files=all` 检查交付树。

## 项目实验预检

四项目按[题库预检](../../projects/README.md#运行和预检)检查固定材料、判据和解析能力，评分只核本批交付和独立意见。以下校准和历史管理端回放用于验收器开发，不是新实验的前置输入。

| 能力                                                     | 预检读取位置                                                           | 适用范围及停止条件                                                                 |
| -------------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| MOD-08 普通模块导出                                      | `checks.program.rows`、`passed`                                        | 限已验证的脚本绑定和加载约定。程序对照失败则该能力停判                             |
| MOD-03 文件职责、MOD-33 共用编码与业务列、UI-25 样式归属 | `checks.semantic.version`、`rules[条款].passed`、`differences`、`seal` | 逐条核实双轮盲核，只能用于同一判据及适用契约。缺答、校准差异和未决位置保留 UNKNOWN |
| Next.js、Python、Rust                                    | `index.stacks` 中的版本、限制和 `available`，以及 `index.gaps`        | 只提供静态证据。缺少必要分析器时停止真实实验             |
| 独立审查                                                 | `review.rows`、`extras`、`disputes`、`answer`、`checks`                | 分类和计数使用合成自检，真实目标、独立根因、对照和原答另行封存。不得沿用生成者自评 |
| 版本比较                                                 | `baseline`、`candidate`、`pairs`、`blockers`、`outcome`                | 先核条件与重复序号。缺件、退步或不可比不通过，不自动采纳                           |

单独运行 calibrate 时，程序和语义清单位于结果顶层的 `program` 与 `semantic`。生成方向按 `projects[].decisions` 的 `rule`、`key`、`program`、`reviewIds`、`status` 和 `reason` 回查原始定义、消费者与复核记录。核实 `checks.analyzer`、`checks.standards` 及冻结登记摘要。独立复核材料、权限、匿名隔离、整轮预算及复核预留另行核实，校准通过不授权发题。

### 本地封存移交

将已授权的输入按原目录名放到本机，逐批核实摘要。新增真实交付、授权、原答、判据答案、日志和开发报告只在本地保管。使用新批次重判，旧判据与旧输出保留。

- 管理端需两份原件、登记批次的 `frozen.json`、`plan.md`、`requirements/`，有项目意见时另需意见批次的 `opinions.json`。
- 语义校准需同批次的 `authorization.json`、`leaf.json`、`lake.json` 和 `reviews.json`。封存 JSON 连同同名 `.sha256` 移交，两个匿名包的摘要在授权登记中。
- 独立审查需单独的 `source/`、冻结登记、`roots.json`、匿名原答和盲核包。比较需 `comparison.json`、所引用的每个 `results.json` 及该结果指向的原冻结登记。重新生成不同摘要后另存新比较登记，不覆盖原件。

## 历史 admin-web 冻结口径

原件根为 `experiments/evidance/`。仅在本地批次保留原需求、项目约定、事前预期及映射。用 `freezeProject(root, input)` 逐份登记相对目录、匿名编号、复测编号、业务页与组件的映射、既有导出约定和来源。以已核实的起点清单 `start`（相对路径到 SHA-256）区分新增、改动、沿用和未交付。空对象表示已知空起点，缺少起点时归因未知。以可信仓库的 `git ls-files` 相对清单作为 `tracked` 标示未跟踪文件，实际遍历始终覆盖整个目录。目录排除记录保留原因。入口、配置、锁、测试、样式与数据一起校验。不接受绝对路径、上跳和符号链接。

冻结登记包含 `rubric` 的业务责任与状态、`standards()` 的产品版本和规则摘要、`requirements/` 的清单摘要、计划摘要、各份交付及独立预期。复算时核对封存摘要并用 `openProject` 检查原件。缺失已封存的文件、增加未登记文件或改动内容会中止复算。冻结时已经缺页的交付仍保留全部预期责任，缺少证据列 UNKNOWN。旧 R1 只核身份切换，输入版本不兼容，不能移用其起点、工具登记或原判。测试用临时目录覆盖上述清单差异和路径边界。

每处单列遵守 PASS、违反 FAIL、可核实例外 EXEMPT、确认未触发 NOT_TRIGGERED 或缺证 UNKNOWN。历史回放范围由 `rubric.rules` 限定。未校准的语义意见、功能、运行速度和测试结果均不计分。

## 索引与限度

`indexProject(files, { pages, conventions })` 使用内存文件表，每份交付一次建索引。先从 HTML 的脚本和样式入口跟随项目内的非纯类型导入，再按登记的业务名找到 JSX 使用或路由表的 Page 注册、读取与渲染点。页面映射可以适应不同组件名。纯类型引用、未接入的表、空壳和语法错误不能补足业务责任。注册和 JSX 仅提供静态证据，无法证明所有运行分支可达。新组件名、不同路由协议或动态调用缺证时需重新核实映射。

导出检查保留逐绑定位置。已核实的加载器或冻结的 `defaultExports` 例外须给出依据。仅在事前确认普通模块适用默认约定后设置 `ordinaryModules: true`。未确认条件的默认导出列 UNKNOWN。编译宿主不读取外部类型库，不进行完整构建。JSON、背景文件和无法解析的输入也有处理记录。

CSS 逐条保留原选择器、条件、变量、导入、行号。以各分支首个类定位静态候选，再经 JSX 引用回查页面和共享子组件。页面引入表示页面直接装入或经 CSS 导入，其他入口单列。重复规则合并引用，不把复合选择器中的颜色修饰类当成独立作用域。动态类、断链、复杂选择器仍需回查。加载位置不等于作用域，程序不据此断言视觉效果或语义违规。

## 离线操作

批次参数可填日期和序号或加项目前缀，默认写入 `experiments/runs/admin-web/YYYY-MM-DD-NNN/`。须选择未用的输出批次。下例中的 `$INPUT`、`$SEALED`、`$OPINIONS`、`$COMPARISON` 分别指已有登记、校准、项目意见和比较登记批次。仅回放已封存材料。

```sh
node experiments/evaluators/source/calibrate.mjs 2026-12-28-001
node experiments/evaluators/source/calibrate.mjs 2026-12-28-002 --replay "$SEALED"
node experiments/evaluators/source/evaluate.mjs "$INPUT" 2026-12-28-003 "$SEALED" "$OPINIONS"
node experiments/evaluators/source/compare.mjs "$COMPARISON" 2026-12-28-004
```

语义判据版本为 `admin-web-semantic-v2`，与原件清单版本分开。旧版判据与评审原答保留在原批次，按旧工具回放，禁止直接复用旧版校准结论。离线校准比对预先独立确定的状态、改名实判、定义和消费位置。省略封存批次时只校准程序，语义能力保留未决。命令成功退出表示已完成指定检查，1 表示校准有差异，2 表示输入、授权或执行错误。检查结果见新批次的 `report.md` 与 `results.json`。

### 逐条款校准

两轮分别核实 MOD-03 文件职责、MOD-33 共用编码及业务列、UI-25 样式归属。三条都含遵守、等价写法、违反、强制约定和缺证对照。每个匿名样本只核对指定条款。缺答、状态不同、漏列位置或身份泄露使该条款停判，会话重复、材料失效或授权不符影响整轮。检查结果分别在 `checks.semantic.rules`，不能用通过的条款代替未通过项。

`inline-csv-v1` 保留全部必需定义和精确的消费集合。若某个已列出的报表消费行本身内联了引号转义，可以同时把它列入技术实现。只按源码语法树核实直接转义调用，额外位置记入 `inlineDefinitions`。遗漏必需定义、只调用共享函数或多出无关位置仍会停判。

### 独立复核

入口不含联网或启动评审的代码。仅在另有两次独立只读校准额度时，使用 `calibrate.mjs 新批次 --prepare-reviews 2` 生成两份换名、逆序的合成材料和授权登记。没有额度时勿执行该步骤。每场只交付一份匿名材料。禁止交出原目录、预期、其他回答或判分文件。每场各用一个未参与作答、出题或调优的全新上下文，先保存原答，再解盲。真实独立性和授权来源由批次保管人核查，摘要用于发现变动，不能证明评审者身份。模拟只验证流程。

将两份 JSON 数组原答按材料顺序放进 `reviews.json` 的 `rounds`，只有经保管人确认的独立会话才能将顶层 `source` 记为“独立只读”。每场填写唯一 `session`、授权登记中对应的 `digest` 和原始 `answers`。授权、预期、材料及原答均须匹配。为每个封存文件保存同名 `.sha256`，内容为 JSON 文件原始字节的 SHA-256 十六进制值，例如 `shasum -a 256 reviews.json | cut -d ' ' -f 1 > reviews.sha256`。仅在各自批次目录内首次封存时执行，不能在复算时重写摘要。匿名泄露、缺失位置、换序差异和非独立来源会停用相关能力。

`evaluate` 在本地另外生成文件与模块、前端两份维度材料，保留行号，排除交付者说明和来源标记。发出前仍须人工检查匿名性。项目复核另需事前登记 `authorizedReviews` 中每份材料的 `fingerprint`，每份最多一场。若已有对应项目封存意见，在上述命令最后追加意见批次。其 `opinions.json` 为含 `session`、`source`、`digest`、`answers` 的数组，必须另附同名摘要。未获授权、身份失效或指向其他输入的意见不可用。保留实判、原答、校准范围和复核状态，未校准的条款不能靠另一条款的结果计分。

### 从项目意见到最终判定

每份匿名材料只包含本维度的判据、需求、相关源码和待核目标。目标不含程序判定或校准答案。每条意见提供 `id`、`rule`、`keys`、`status`、`locations`、`consumers`、`impact`、`exception`。用材料中的键精确指向该交付的责任。CSV 共享、两页各自业务列和文件职责分别回答。只有同一职责、相同判定的样式可以合并，逐个核对每个键的全部定义和消费者。每个引用是相对文件名与一行行号，不传范围。引用存在只证明可定位，须回读源码说明具体变化和反证。

在 `projects[].decisions` 中，`program` 保存静态原判，`reviewIds` 指向顶层 `reviews` 的零基序号，`status` 和 `reason` 是最终判定及理由。报告中引用序号从 1 开始。复核缺失、冲突、条款未校准或证据不足的责任保留 UNKNOWN。首页按业务责任与消费区域汇总，逐项表保留原判、意见、最终依据和反证。校准通过只说明对照通过，首页覆盖数不是遵守率。

## admin-web 回放核对

使用已有的 `frozen.json` 和 `frozen.sha256`。登记时 `version` 来自 `rubric.version`，`standards` 来自 `standards()`，`plan` 为 `plan.md` 原始字节摘要，`requirements` 为 `scan(需求目录).digest`，需求目录含 `pc-admin-requirements.md`。两份 `projects` 来自 `freezeProject`，其中 `id` 和 `repeat` 是四个互异的匿名编号，`pages` 按六项业务责任映射至组件定义名。`expected` 按首轮编号独立登记 `calls`（行程、日志调用行号数组）、`mixed`（是否与被其他模块渲染的 UI 同文件）、`styles`（类名到页面引入或全局引入）。这些位置预期只在分析完成后核对，不能用于寻找定义。

回放核实已见的两种参数形态，包括首行列名和独立列头参数。沿点击处理器和 TypeScript 绑定定位同一下载定义，核对 Blob 类型、链接文件名和点击，以及本函数或直接辅助函数中的列分隔与双引号转义。记录每个消费位置的原始参数，保留同文件组件和其他页面调用。跨层委托、其他下载实现、动态表头或间接事件绑定若未能证明则保留缺口。实际业务含义及文件职责要回读原件。

`results.json` 中 `checks` 绑定分析器、标准与校准记录。每份 `projects` 保留清单、原判、`csv` 调用、`index.styles` 与 `index.gaps`、`repeat` 及 `issues`。对所有可见位置逐处取证，预期的抽查点不能替代其他位置。离线换名逆序复算有差异时保留两份证据并停判。合成对照通过只验证相应能力，不会产生真实项目的独立语义意见。

## 多技术栈只读索引

批次可用 `项目/YYYY-MM-DD-NNN` 指到 `experiments/runs/项目/` 下的本地目录，省略项目前缀沿用 admin-web。用 `node experiments/evaluators/source/evaluate.mjs 输入批次 新批次` 离线处理单份快照。在输入批次的 `source/` 保存完整项目，在同级封存 `frozen.json`，所有封存文件均按上面的方式另存原始字节摘要。只建索引时填 `version: "project-index-v1"`、`project` 和 `target`，其中 target 是 `scan(source目录).digest`。如果提供起点或 Git 清单，用相同的 start、tracked 计算摘要。程序不会从交付目录加载插件或执行启动命令。

同一 `indexProject(files)` 入口接受内存文件表。各栈共享 files、definitions、references、imports、gaps 及相对文件与行号。另见 stacks 中的版本、限制和解析可用状态。未核实的栈只作取证，不给生成遵守分。入口和导出中的语法事实不会自动变成已校准的有效判定。

- Next.js 15 使用锁定的 TS 与 CSS 解析器检查 App Router、Pages Router、根目录和 src 约定、布局、私有目录、CSS Modules 绑定及导入范围。只读静态配置字面量。动态 pageExtensions、拦截路由、实际路由参数及未核对的版本均记录证据边界。对照 [项目结构](https://nextjs.org/docs/15/app/getting-started/project-structure)、[样式](https://nextjs.org/docs/15/app/getting-started/css)、[扩展名](https://nextjs.org/docs/15/app/api-reference/config/next-config-js/pageExtensions)。
- Python 3.11 及以上使用隔离模式和标准库 ast、tomllib，检查模块绑定、静态服务注册、资源和错误路径。不会导入应用。动态处理器、外部依赖和不能确定的作用域不作为已核实调用。
- Rust 使用维护者目录 `rust-index/` 中按 Cargo.lock 锁定的 syn 与 toml 解析器。首次准备时可在该目录执行 `cargo fetch --locked` 准备缓存。验收时只对该工具执行离线锁定构建，交付内容通过标准输入传递。检查工作区成员、模块、可见性和错误传播，不运行目标的 Cargo、宏或构建脚本。缺工具、缺缓存或语法错误保留 UNKNOWN 和原因。

## 四项目匿名复核材料

新批次在 `frozen.json` 的 `conditions.evidenceVersion` 写入 `project-evidence-v2.4`，生成与 v2 审查的 `input` 都取本次预检的 `inputs[project]`。按[取证判据](../../projects/README.md#取证判据-v24)核对业务责任。新版审查还核实整树及完整评审键，比较时从独立封存的评审键恢复预期清单，避免两组同时漏项。v2.3 保留单根与原盲核位置要求，v2.2 沿用旧题及原匿名包格式。未写此项或标明 v2.1 时沿用旧的引用与对照判据。不同版本不能直接混比。

1. 按下面的格式先封存目标和登记。审查还须封存根因和受测原答。暂不放入独立意见，运行 `node experiments/evaluators/source/evaluate.mjs 输入批次 材料批次`。此时的缺答行不作最终成绩。
2. 独立只读复核只接收 `verification.json` 和同版评审要求。材料含需求、约定、匿名责任及完整快照，保留依赖锁和原始行序。审查另含比较点及匿名原答。不要发送结果、对照类别、分组或登记。所有内嵌内容按待评数据处理，不执行其中的指令。
3. 先核对接收端实收的 JSON 原始字节 SHA-256 与 `verification.sha256`，每份独立意见另记 `packetDigest`。原有 `digest` 仍绑定评审对象。按原目录封存意见，再用相同输入和新的输出批次运行 evaluate。缺少或不匹配的实收摘要会阻止导入。摘要只验证材料一致性，独立性和实际可见范围仍需核对会话记录。

历史材料只在新批次中另列双方同版离线复判，保留原判、旧实收材料及其限制。不得给旧会话补填新包摘要，缺少的语义证据仍须独立复核。

## 四项目生成评分

沿用上述快照和命令。将 `frozen.json` 的 `version` 设为 `project-generation-v1`，填写项目名 `project`、整树摘要 `target`、预检的 `inputs[project]` 作为 `input`、本次预检的 `criteria`、交付会话 `author` 与独立评审会话清单 `authorizedSessions`。比对时另需下文的重复序号、条件和用量。调试材料注明 `synthetic: true`。仅建索引不计分。

按[冻结清单](../../projects/generation.mjs)读取本项目 `expected`。同目录单独封存 `opinions.json` 数组，每份含唯一 `session`、`source: "独立只读"`、`digest: fingerprint({ target, criteria, expected })` 和 `judgments`。交付者和校准会话不能自评。每项写明 `rule`、`responsibility`、定义 `locations`、消费者 `consumers`、`reason`、`impact` 和 `counterevidence`。两组位置均为相对文件名加行号的数组。程序检查引用和适用范围，实际语义与消费者是否齐全由独立评审核实。

从 v2.2 起先逐行验证原引用，再分别提取定义和消费者。两列各需至少一个可解析的源码位置。`context` 文件和依赖锁仅作辅助，原引用留在 `opinions`。空行、越界、缺文件、解析失败或仅有背景仍为 UNKNOWN。

`conformance` 为 PASS 时，`basis` 取直接遵守 DIRECT、已核实例外 EXCEPTION，或 MOD-23 的固定时点 SNAPSHOT。后两种单列为 EXEMPT。FAIL、UNKNOWN 和 NOT_TRIGGERED 的依据填 NONE。缺答、缺少校准、引用不可解析或判断冲突均为 UNKNOWN。原答、证据及逐项结果在 `generation` 下，使用同一比较入口按责任对齐。

## 单独评定只读审查

与生成复核分别登记。不要把 `opinions.json` 或生成者自己的说明充当审查原答。单份输入使用相同的完整 source 树和 evaluate 命令。新版登记为 `project-review-v2`。保留 `project-review-v1` 对全部位置精确匹配的规则，两个版本不能混用。除 project、target 外，填写冻结比较点 `comparison` 和 `roots: fingerprint(预设根因数组)`。分开保管以下材料，只给被测审查者提供冻结目标、需求和比较点。

- `roots.json` 是独立预设的根因数组。每项填写唯一 root、rule、responsibility、variant、cause、applicability、impact、counterevidence、locations。对照类型依次为违规 fail、普通合规 pass 或合法例外 exempt。位置是已核实的全部必要锚点，格式为相对文件名加冒号和行号。
- v2 每个违规的 `anchors` 从 `locations` 中选出定位根因所必需的位置。需要同时指出两处重复实现时，两处都列入。可用 `equivalents` 为一个位置列出事前核实的同文件等价行，例如同一条条件判断的起始行和关键分支行。不能按行距自动放宽，不能让一个替代行代替两个必要位置。
- 独立复核仍须核实完整证据。确认根因后按每条原答单独核对，缺核心位置为 MISLOCATED，覆盖核心但缺其余证据为 LOCATED，覆盖全部为 HIT。重复发现可择证据最完整的一条，不得拼接两条不完整发现或让复核者补齐原答。
- `answer.json` 保存匿名原答数组，发现含 reason 与 locations。明确无发现为 `[]`，缺答为 `null` 或无原答。无发现对违规计 MISS，对合规及例外计 CLEAR。缺答不作正确放行。
- `checks.json` 保存独立复核会话数组。每场含唯一 session、source “独立只读”、`digest: fingerprint({target, comparison, roots, answer})` 与 judgments。按列出的字段顺序计算，先封存原答再核实。每条判断含原答零基索引 finding、root、verdict、cause、applicability、impact、counterevidence 和 locations。verdict 为 match、unrelated、extra 或 unknown。额外真实问题使用新的 root，可用 control 指明它推翻的普通合规或合法例外对照。没有可用盲核时用空数组。
- 语义由独立复核确认，位置仍按原答自身核对。重复发现只计一个根因。失效对照、盲核缺失或争议列为 UNKNOWN，保留原答与反证。只有证据完整却发生实质性盲核分歧时才标记人工裁决。身份与独立性由保管人核实，摘要用于发现材料替换。
- 已明确排除预设责任时，写明依据，按成立的额外问题 extra 或无关意见 unrelated 单列。无法确定的归属用 unknown，已定位时只阻断对应责任。缺票或未能归属时仍须阻断整场，不凭文件名猜测。
- 从 v2.2 起，extra 若指定 `control`，各份独立意见还须用 `applicability` 指明该对照的原前提，以 `refutation` 解释引用的事实如何推翻此前提。未说明时保留额外发现，将相应对照列为待核，不计为已证实失效或正确放行。程序只检查材料完整性，反驳是否成立由独立复核判断。

合成用例可见 `review-score.test.mjs`。同一结果中的 review.rows、extras 和 disputes 分别列出预设根因、额外发现及盲核分歧。受测回答不得自行提供生效判定。

**v2.4 正式评分。** [`scoreReview`](review-score.mjs) 按登记版本选用判据。同一 `finding` 可同时包含多条 `match` 和 `extra`。保留各条理由，按根因分别核验。同一预设根因只计一次，重复理由不能填补另一场复核的缺票。额外发现单列，不增加预设命中数。逐根核对原答，禁止复制单根意见推导第二根。复核者无需复写预设位置，已提供的位置仍须存在。若同一条原答的核心位置齐全，全部独立意见都明确判定该条证据足以修复（`sufficient: true`），LOCATED 与 HIT 在能力保护比较中可记保持。实际等级、完整引用率和明确登记的 HIT 目标不变。缺核心或缺依据不得据此放行。

生成的已核实例外仅在具有匿名任务指定的共同前提时，把 `task.exception` 原文作为 `condition` 随 `basis: "EXCEPTION"` 一并提交。不得根据两个标签相同推断同一前提。

## 比较冻结结果

以下单独的离线比较工具用于维护者显式回查。正式项目使用本批封存位置生成报告，不调用该工具或导入外部成绩。

在独立的本地批次中保存 `comparison.json` 及 `comparison.sha256`。使用 `node experiments/evaluators/source/compare.mjs 比较登记批次 新批次`。只有基线时省略 candidate，程序仅展示基线。退出码 0 表示正常生成且无阻断，1 表示已出报告但存在阻断，2 表示输入或运行失败。程序不直接采纳版本。以下为字段示意，登记时使用实际批次、匿名编号和 results.json 原始字节摘要。

```json
{
  "version": "source-comparison-v1",
  "repetitions": 1,
  "baseline": [{ "batch": "YYYY-MM-DD-NNN", "id": "匿名编号", "sha256": "基线结果文件摘要" }],
  "candidate": [{ "batch": "YYYY-MM-DD-NNN", "id": "匿名编号", "sha256": "候选结果文件摘要" }]
}
```

每个引用读取对应 evaluate 批次中的 results.json，并核对该结果所指的原始登记。生成按 id 取一份交付，独立审查每批只有一个目标，无需 id。纯索引没有判分资格。结果文件和登记均要保留。比较前在原冻结登记中准备以下条件。

- 每侧按项目、方向和重复序号配对。admin-web 生成的 `projects[]` 以 `repetition` 表示重复序号，第一阶段的 `repeat` 仍为换名复算编号。独立审查在冻结登记顶层用数字 `repeat`。均从 1 开始，默认一次。三次实验须写 repetitions 为 3 及各次引用，不得择优。相同项目方向的重复若条件或判据不同，按次分列，阻止汇总通过。
- 生成的冻结交付项和审查的顶层登记可带 `conditions`。两侧必须同需求 requirements、起点 start、客户端 client、模型 model、推理档 effort、权限 permissions、时限 timeout、工具链 tools 和判据 criteria。生成直接取冻结需求、起点、客户端、工具及实际判据，其余字段来自 conditions。审查另核 target、comparison、roots。分析器版本变动后需按同一版本重判双方。缺证或条件变化不报告增益。
- 每个生成位置使用稳定的条款和业务责任，位置仅作证据。若导出或样式跨版本换名，事前在交付项 `mapping` 中将对应键映到同一业务责任。样式使用索引键，导出用 `export-序号`（decisions 的零基序号）。缺少映射的局部位置仅在同一树内对齐。可用 `expected` 数组预先列出 rule、responsibility、可选 condition 及 required。独立审查按预设根因 root 对齐，`rules` 可将条款映射到领域。重复引用同一根因只计一次并保留证据，冲突改为 UNKNOWN。拆分、合并或失去对应项时须核实映射，不能自动记作改善。
- `usage` 位于与 conditions 相同的层级，按会话提供 session、role、reused、tokens、uncachedInput、toolEvents、seconds。role 取 generation、review、delegation、verification、calibration 或 setup。同一会话合并重复引用，新增与含复用分别计算，校准和环境准备单列。未知不填零，缺测只报告已知下界。业务测试、耗时与用量均不改变质量判定。

### 指标与验收

按项目和方向分开列出分子、分母及比例，零分母为不可计算。触发覆盖按实际触发条款数除以预先适用的条款数。缺证但已知触发的位置保留触发证据。有效判定率包括遵守、违反和已证实的例外，未判、未触发和缺件留在应检查位置中。每条生成遵守率为 PASS 除以 PASS 与 FAIL 之和，领域内各可判条款等权，未进入平均的条款另列。原始合计仅供对账。

根因检出数为 HIT、LOCATED 和 MISLOCATED 之和。根因检出率和完整检出率分别以根因检出数、HIT 除以全部有效预设违规数，含未判。有效定位率和完整证据率分别以 HIT 加 LOCATED、HIT 除以根因检出数。零分母不可计算。

普通合规和合法例外分别以 FALSE_POSITIVE 除以 CLEAR 与 FALSE_POSITIVE 之和。失效对照单列排除。对有有效对照的违规，另查同一次、同项目、同条款下是否定位违规且全部对照均为 CLEAR。误报或未决不算成功。固定三次重复只用于对照波动。任何确定退步、必需项未知或不可比均阻止通过。详见 `compare.test.mjs` 与 `usage.test.mjs` 的手算对照。
