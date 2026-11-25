<h1 align="center">Praxis</h1>

<p align="center"><em>/ˈpræk.sɪs/</em></p>

<div align="center">

[![CI](https://github.com/onekyuu/praxis/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/onekyuu/praxis/actions/workflows/ci.yml)
[![codecov](https://codecov.io/github/onekyuu/praxis/graph/badge.svg?token=YG383ZZQT4)](https://codecov.io/github/onekyuu/praxis)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)](#安装与使用)
[![License MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

praxis 为当前 Coding Agent 模型提供可按任务读取的工程与代码规范，帮助功能开发、缺陷修复和代码审查遵循业务项目约定，并交付实际验证证据。

规范正文与索引位于 `content/guidance/`，任务入口位于 `content/skills/`，工作流位于 `content/workflows/`。当前 npm 包可接入 Codex，已部署的入口见[安装与使用](#安装与使用)。

## 安装与使用

使用 Node.js 24 或更高版本、npm，以及已加入 `PATH` 且支持 `codex plugin` 命令的 Codex CLI。旧版曾以无 scope 的 `praxis` 包名安装。首次迁移到 `@onekyuu/praxis` 时，请先运行 `npm uninstall --global praxis` 释放全局命令入口。

从 GitHub Packages 安装时，使用有包读取权限的 GitHub 账号登录一次。在密码提示中输入带 `read:packages` 权限的经典 PAT。

```sh
npm login --scope=@onekyuu --auth-type=legacy --registry=https://npm.pkg.github.com
npm install --global @onekyuu/praxis@latest
```

也可以登录 GitHub，从私有仓库的 [Releases](https://github.com/onekyuu/praxis/releases) 下载 `.tgz` 附件，将示例替换为实际文件路径。

```sh
npm install --global /absolute/path/to/onekyuu-praxis-0.1.1.tgz
```

安装 npm 包后，接入 Codex 并确认部署版本。

```sh
praxis --help
praxis install
praxis status
```

`npm install` 安装命令及其运行依赖。运行 `praxis install` 并确认摘要后，才会将插件接入 Codex。使用分发包无需作者的源码目录或 pnpm。

### 命令与语言

| 用途            | 交互或只读命令     | 非交互示例                                      |
| --------------- | ------------------ | ----------------------------------------------- |
| 安装插件        | `praxis install`   | `praxis install --client codex --yes --lang ja` |
| 查看安装状态    | `praxis status`    | `praxis status --lang en`                       |
| 卸载插件        | `praxis uninstall` | `praxis uninstall --yes --lang zh`              |
| 升级 CLI 和插件 | `praxis upgrade`   | `praxis upgrade --yes --lang en`                |
| 查看用法        | `praxis --help`    | `praxis --help --lang zh`                       |

交互式安装、升级和卸载先提供「中文」「日本語」「English」，按系统语言默认高亮，无法匹配时高亮英语。改选后，本次提示、摘要、结果和错误都使用所选语言。语言菜单和操作确认处均可取消，退出码为 `0`。按 Ctrl-C 中断返回 `130`。

非交互安装需要 `--client codex --yes`，升级和卸载需要 `--yes`。这三个命令都会展示摘要和归属检查结果。`--lang zh|ja|en` 优先于系统语言，省略时按系统语言选择，无法匹配时回退到英语。缺少必要参数或传入无效值会在写入前返回非零。若 `--lang` 缺值或无效，错误使用系统默认语言。

### Codex App、CLI 与重载

使用同一 Codex 用户配置的桌面 App 和 CLI 共用一次接入。Praxis 在 `~/.local/share/praxis/codex/marketplace/` 生成本地来源 `praxis-local`，其清单位于 `.agents/plugins/marketplace.json`。当前源码生成的插件 `praxis@praxis-local` 位于该来源的 `plugins/praxis/`，其中有 `plugin.json`、七个 `skills/*/SKILL.md`、`references/guidance/`、`references/workflows/` 和 `.praxis-install.json` 归属记录。共享编排工作流随插件部署到 `references/workflows/orchestration.md`。

安装或升级后，Codex App 可退出并重新打开，再新建会话。Codex CLI 可结束旧会话，再运行 `codex` 启动新会话。插件缓存由 Codex 管理，更新时由 Praxis 调用宿主刷新。需要确认启用状态时，可运行以下命令。

```sh
praxis status
codex plugin list --marketplace praxis-local --json
```

`praxis status` 分别报告候选包版本、本地已安装版本和 Codex 报告的插件版本。它按候选包的资源清单检查插件文件（含工作流），同时显示本地发布状态、冲突和下一步。状态查询只读。Codex 确认启用了当前版本后，按提示重载或启动新会话，再验证 Skill 加载和实际任务执行。

### 配置 Codex 角色模型

在 Codex 中用 `$` 选择 `setup-models`，或明确请求「配置 Praxis 的长期审查模型」。选择角色、席位及当前会话支持的模型和推理档位。核对拟修改的字段和文件，再确认保存。恢复宿主默认也通过该入口。运行 `praxis role-models inspect --client codex` 可只读查看席位和原生角色状态。[角色模型配置工作流](content/workflows/setup-models.md)

保存后新建会话，可以直接请求「独立审查这份差异，只交付报告」。当委派已获准且对应角色已加载时，工作流优先采用适用的长期选择。只为本次任务指定角色或模型时，设置仅用于该次委派。配置应用与实际模型分别按宿主证据核实，Codex App 和 CLI 的验证结果以[验证范围](#验证范围)为准。[Codex 角色模型配置](content/workflows/codex-models.md)

Praxis 的安装、升级和卸载都保留 `~/.local/share/praxis/role-models.json` 与 `$CODEX_HOME/agents/` 下的角色文件。

### 升级、失败恢复与卸载

- **一键升级。** npm 全局安装的用户可运行 `praxis upgrade`。命令从已配置的 npm registry 读取稳定的 `latest`，展示当前与目标版本、全局前缀以及 Codex 插件的拟执行动作。确认后先更新并核实 CLI，再用新版包同步归属明确的现有插件。只有 CLI 时只更新 CLI，无需 Codex 可用。目标比当前 CLI 或插件更旧时跳过降级。
- **首次迁移。** 旧版没有 `upgrade` 命令时，先运行 `npm install --global @onekyuu/praxis@latest` 安装包含该命令的版本。需要同步已有 Codex 插件时运行 `praxis install`，核对版本、资源和清除提示。后续可用 `praxis upgrade` 完成这两步。
- **升级工作流。** 用包含编排工作流的包升级第二阶段插件时，Praxis 会替换整套插件并刷新 Codex。若当前版本缺少 `orchestration.md`，`praxis status` 会提示修复文件。运行 `praxis install` 并确认，即可重新生成整套插件。
- **使用 Release 归档。** 从 [GitHub Releases](https://github.com/onekyuu/praxis/releases) 下载所需版本的 `.tgz` 后，按上方示例用 npm 安装本地文件。离线安装需在本地缓存运行依赖。按需运行 `praxis install` 同步 Codex，再用 `praxis status` 核对版本。
- **重试升级。** 先根据输出处理 registry 认证、npm 或 Codex 失败。CLI 已达到目标版本时，再次运行 `praxis upgrade` 会跳过 npm 重装。插件文件仍旧或同版本缺件时，经确认替换整套生成内容。新版文件已发布但仍待接入时，只重试宿主步骤。插件文件齐全且 Codex 已确认目标版本时，重复执行无需写入或注册。手动安装 Release 归档的用户可用 `praxis install` 执行相同的插件维护操作。
- **安全卸载。** 运行 `praxis uninstall` 并确认清除范围。Praxis 先通过 Codex 卸载，再清理已核实归属的插件目录及其中的工作流、手工修改和额外文件。仅注销独占来源，共享来源、其他插件、业务仓库和目录外文件会保留。需要移除 npm 命令时，可随后运行 `npm uninstall --global @onekyuu/praxis`。

如果确认后版本、来源或归属发生变化，或操作范围扩大，重新运行原命令查看摘要。有归属冲突时，先核对目标目录和 marketplace 来源。生成失败会保留旧产物。发布失败时按报告核对仍在原位的旧产物或保留的备份路径，再重试或恢复。

## 任务入口

| 入口                                                   | 适用请求                                 | 交付                                             |
| ------------------------------------------------------ | ---------------------------------------- | ------------------------------------------------ |
| [develop](content/skills/develop/SKILL.md)             | 功能设计、方案比较、实现需求或重构       | 设计依据或授权范围内的代码改动与验证             |
| [debug](content/skills/debug/SKILL.md)                 | 复现、诊断或修复已报告的异常、回归或变慢 | 症状和根因证据。获准修复时附差异及回归结果       |
| [review](content/skills/review/SKILL.md)               | 审查提交、分支、PR 或工作区改动          | 按影响排序、附位置和触发条件的问题报告           |
| [investigate](content/skills/investigate/SKILL.md)     | 熟悉已有项目，查证调用链、行为或故障     | 有来源的项目上手说明或调查结论                   |
| [verify](content/skills/verify/SKILL.md)               | 验收已有补丁、版本或产物                 | 实际检查、被检对象、结果、证据和未验证项         |
| [setup-models](content/skills/setup-models/SKILL.md)   | 明确要求设置、更新或清除长期角色模型     | 拟改差异、确认后的配置结果及运行验证状态         |
| [setup-project](content/skills/setup-project/SKILL.md) | 新项目或子项目的初始化                   | 五项推荐、文件与命令预览、确认后的骨架和检查结果 |

在已部署对应 Skill 的 Codex 插件中，可直接用普通请求匹配入口，也可在输入框键入 `$` 显式选择。显式选择优先，写入仍需用户授权。[验证范围](#验证范围)

- 「只查清这条调用链」对应 `investigate`，交付有位置和证据的结论。
- 「刚接手这个项目，怎么跑、怎么测、先读哪里？」也对应 `investigate`，会给出命令及其验证情况，并沿一个典型功能指出阅读起点。
- 「比较两个功能设计，只交付方案」对应 `develop`，交付取舍、综合设计及核验依据。[设计比较流程](content/workflows/multi-model.md#设计比较)
- 「核对当前补丁是否满足验收条件」对应 `verify`，执行已有检查并报告结果。
- 「审查这份差异」对应 `review`，在问题报告处结束。「审查并修复确认的问题」可在授权范围内修复并复验。

「用团队模板初始化这个项目」可直接选 `setup-project`。在缺少可沿用骨架的目录请求开发功能时，`develop` 也会引导初始化。可以采用整套推荐、逐项调整或自定义；确认文件和命令预览后才开始生成。[项目初始化工作流](content/workflows/setup-project.md)

低风险、范围明确且有稳定检查入口的任务可以走短流程，保留目标、必要检查和实际结果。涉及持久化、权限、失败恢复或跨调用边界的任务展开相关步骤。[工作流索引](content/workflows/README.md)

### 编排与独立审查

在 Codex 中可直接说「请独立审查这份差异，只给报告」，也可以用 `$` 选中 `review` 后指定范围。开发或修复请求可附加「交付前做独立审查」「独立审查可选」或「本次禁止委派」。需要审查后修复时，在请求中写明允许修复的问题范围。

委派取决于当前 Codex 会话开放的原生子 Agent 能力、权限和可用名额。安装状态反映插件接入和资源情况。请求可指定角色、允许的模型和档位，以及「并发最多一名，自动修复最多一轮」等本次上限。执行遵守宿主和项目限制，报告已知用量和停止原因。精确费用取决于实际用量。[编排工作流](content/workflows/orchestration.md) · [配置和资源说明](content/workflows/codex-models.md#本次任务的资源限制)

可以指定「由两个不同模型独立审查这份差异，只交付报告」。多模型审查要求不同的实际模型核对同一差异，行为发现由主会话复跑确认。修复后按原有约束复审新差异。缺少必要能力或证据时暂停关联步骤，独立审查可选时可沿用获准的单模型路径。报告按实际证据标注执行方式。[多模型协作](content/workflows/multi-model.md#多模型独立审查)

第三阶段在 macOS 的 Codex CLI 和 App 中实测了原生委派。CLI 新会话从隔离安装自动发现已启用插件并读取入口与编排工作流。App 验收显式读取隔离安装中的 Skill 和工作流，再调用原生工具。两种宿主均观察到并行调查、唯一实施者、独立审查及复审。App 另核实了中断后的子任务终态。会话中实际可用的操作与参数以宿主工具说明为准。[第三阶段验证范围](#验证范围)

### 进度与续做

宿主任务列表和计划功能是会话中的可选能力。有这项能力时，用它跟踪多步任务，并在会话中记录产物和验证证据。仅有会话记录时，在会话中保留当前步骤、实际状态、证据和下一步。当前会话模型负责执行或协调步骤，结论限定在实际检查覆盖的范围。

中断后，可在保留记录的会话中请求继续，也可在新会话提供交接摘要。续做时核对当前授权、代码（包括未提交的差异）及检查条件。旧证据仍适用时可沿用，受影响的检查按当前代码重跑，缺少证据或无法重跑的检查标为未验证。

检查失败时报告实际结果。权限阻塞时说明可继续的条件，并列出未执行的检查。用户取消后停止任务，能回复时说明已完成的部分和可接续的位置。只有必要检查全部通过时才报告验收通过。[步骤状态与证据](content/workflows/README.md#步骤状态与证据) · [中断与续做](content/workflows/README.md#中断与续做)

## 按需读取与项目约定

入口先读取[通用实施要求](content/guidance/implementation.md)，再按任务涉及的内容选择[书写](content/guidance/writing.md)、[设计拆分](content/guidance/design.md)、[文件模块](content/guidance/modules.md)、[数据错误边界](content/guidance/boundaries.md)和[验证](content/guidance/verification.md)。正文保持一份，不要求每次全量加载。

接口、权限和后台任务按需读取[后端服务](content/guidance/backend.md)。涉及查询、事务、表结构或迁移时读取[关系型数据库](content/guidance/database.md)。

安装方案以客户端为选择单位。当前支持 Codex，整套插件包含七个入口、对应工作流、完整规范及索引。

执行任务时，入口根据实际改动读取相关正文。例如，React 页面改动涉及布局时读取前端通用与 React 专项，涉及 TypeScript 类型契约时再读 TypeScript。Python 后端任务按需读取 Python、Backend，以及涉及关系型数据库时的 Database。其余规范文件仅随包存放。[规范索引](content/guidance/README.md)

规范区分正确性要求、条件性原则和风格默认值。业务项目的明确规范、工具配置与稳定惯例优先于风格默认值；正确性问题仍按真实契约核实。拆函数、组件或文件依据职责、状态和理解成本，不按统一行数触发；不为采用个人默认风格扩大改动。

## TDD 与证据

完整策略见 [TDD 指导](content/guidance/tdd.md)。有清楚、稳定测试路径的行为变更默认采用小步红—绿—重构，可实用回归的缺陷先在原代码上观察目标行为失败。环境故障和无关编译错误不是有效红灯；首次已通过要查明原因并据实记录。

保持行为的重构先确认相关测试基线，必要时补刻画测试，保持绿色重构并复验。文档、纯格式等改动检查实际产物；无实用测试路径且未明确强制 TDD 时，说明原因、执行最接近行为的验证并列出未覆盖部分。用户或项目明确要求 TDD 时，遇到无法执行的障碍需报告并等待调整，不能静默改为事后补测，也不能删除已有实现补做红灯。

交付报告区分通过、失败和未执行，证据对应最终代码。缺少 TDD 记录不能单独证明代码错误；文件存在、模型自述和局部检查通过也不能替代真实任务验收。

## 开发与测试

开发基线为 Node.js 24，使用项目指定的 pnpm 12.16.1；TypeScript 保持严格检查与 ESM，语言目标为 ES2024，Node 类型使用 24 系列。

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm test
```

`pnpm build` 只将生产源码编译到 `dist/`。`pnpm test` 先清理 `.test-dist/`，使用 `tsconfig.test.json` 编译源码与测试，再在该目录中运行 Node 内置测试，避免重复执行 TypeScript 源测试或保留已删除测试的旧输出。`dist/` 与 `.test-dist/` 均由 Git 和格式工具忽略。

运行指定测试文件时，参数使用测试编译目录中的相对路径和 `.js` 扩展名，例如源码 `tests/runtime.test.ts` 对应：

```sh
pnpm test tests/runtime.test.js
```

也可分别执行编译与指定测试：

```sh
pnpm test:build
node --test .test-dist/tests/runtime.test.js
```

CLI、安装生命周期和打包测试使用隔离目录。以下命令可复查交互和非交互入口、升级与恢复、归属检查、安全卸载及真实 npm 包清单。

```sh
pnpm test tests/cli/interactive.test.js tests/cli/noninteractive.test.js
pnpm test tests/installation/reapply.test.js tests/installation/recovery.test.js tests/installation/uninstall.test.js
pnpm test tests/packaging/package.test.js
```

打包机安装开发依赖后，可以从源码目录之外执行以下命令。打包时会清理并重新生成 `dist/`，归档包含 CLI、七个 Skills、工作流及模型配置说明、14 份规范及两个索引。

```sh
npm pack /absolute/path/to/praxis --pack-destination /absolute/path/to/output
```

## 手动发版

1. 待发布改动合入 `main` 后，从最新 `main` 创建发版分支。修复用 `npm version patch --no-git-tag-version --force`，增加兼容功能用 `npm version minor --no-git-tag-version --force`。同一版同时包含两类变更时选 `minor`。这里的 `--force` 让 npm 能在项目声明 pnpm `devEngines` 时执行升版。
2. 在 `CHANGELOG.md` 添加 `## [X.Y.Z] - YYYY-MM-DD`，填写用户可感知的新增、修复或迁移事项。将 `package.json` 和 `CHANGELOG.md` 提交到发版 PR，合并到 `main`。
3. 获取最新的 `main` 历史，核对发版提交的版本号和 changelog。将下方变量换成实际版本与已合入 `main` 的发版提交 SHA，只推送这次发版的 tag。

   ```sh
   git fetch origin main
   release_version=0.1.1
   release_commit=REPLACE_WITH_MERGED_COMMIT_SHA
   git tag -a "v$release_version" "$release_commit" -m "Praxis $release_version"
   git push origin "refs/tags/v$release_version"
   ```

4. 在 Actions 查看该 tag 的发布运行。成功后，GitHub Packages 提供该 npm 版本，GitHub Releases 提供同一份 `.tgz` 和对应的 changelog 说明。

发布失败时，先看失败步骤，再在同一次 Actions 运行中选择 **Re-run failed jobs**。如果 npm 版本已经发布且归档一致，重试会补齐 Release。若提示同版本内容冲突，先核对两个渠道的已有产物和发版提交。需要更正已发布内容时，使用新的版本号和 tag。等当前版本完成后再推送下一版 tag。

## 安装预览

安装时用户选择目标客户端。选中 Codex 后，当前版本会部署七个 Skills、对应的工作流和 14 个规范主题。工作流及其索引位于 `references/workflows/`，规范正文及其索引位于 `references/guidance/`，任务运行时按需读取。

运行 `praxis install` 查看摘要并确认。使用 `praxis install --client codex --yes --lang zh` 进行非交互安装时，仍会显示摘要并执行同一预检。必需依赖缺失或出现归属冲突时，两种方式都会停止安装。

| 字段                                   | 含义                                                     |
| -------------------------------------- | -------------------------------------------------------- |
| `client`、`targetDirectory`            | 目标客户端和本机插件目录                                 |
| `entries`、`resources`                 | 随安装包交付的入口、工作流、规范及索引                   |
| `installedVersion`、`candidateVersion` | 本机已部署版本及当前包版本                               |
| `maintenance`                          | 首次安装、替换版本、修复缺件、仅重试接入或无需变更       |
| `deployment`、`hostActions`            | 拟执行的文件操作、Codex 来源和插件操作                   |
| `limitations`、`conflicts`             | 必需依赖、兼容性和归属问题，例如缺少工作流文件或来源冲突 |
| `clearsLocalFiles`                     | 替换或移除专用插件目录会清除其中的手工修改和额外文件     |

预检只读检查包内必需资源及引用、目标归属、marketplace 来源和本次所需的 Codex CLI 命令。宿主仍可在实际执行时按策略拒绝操作。预览及取消均保留已有插件文件、安装记录和宿主配置。请将需要保留的个性化配置放在生成目录之外。

编排能力取决于当前 Codex 会话。会话没有子 Agent 工具时，仍可安装和维护插件。需要确认独立审查等编排能力时，请在新会话中实际运行相应工作流。

如果同版本文件齐全且 Codex 已确认接入，摘要中的维护信息如下。

```text
已安装版本: 0.1.1
候选版本: 0.1.1
计划动作: 无需变更
文件操作: 无
Codex 操作: 无
```

可运行[资源解析测试](tests/installation/selection.test.ts)和[只读预览测试](tests/installation/plan.test.ts)。预览测试使用真实临时目录和注入的宿主状态。

```sh
pnpm test tests/installation/selection.test.js tests/installation/plan.test.js
```

## 验证范围

在 macOS 27.2 arm64 的 Codex CLI `0.171.0-alpha.13` 上，已使用同一候选包验证 `setup-models` 的预览、确认、取消及不可用模型提示。新会话的普通独立审查使用已配置的主席位；双席位审查使用了两个不同的实际模型；单次覆盖保留长期配置。短流程完成验证，原生委派次数为零。

同版本的本地 Codex App Server 能发现 `praxis:setup-models`，并在未指定角色或模型的只读审查中实际使用已配置的主席位。用户已确认 Codex App `26.1117.41037` 桌面端能看到该 Skill。桌面端的自定义角色加载和实际执行仍待验证。

| 环境                                            | 已验证                                                                                                                                                                                                                                            | 未验证                                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| macOS 27.2 arm64 · Codex CLI `0.171.0-alpha.13` | 第四阶段 `0.3.0` 候选包的隔离安装、升级和卸载，原生自定义角色、双模型设计、双模型审查、修复后复审和模型不足路径。                                                                                                                                 | 其他 CLI 与系统组合的第四阶段行为。                   |
| macOS 27.2 arm64 · Codex App `26.1117.41037`    | 显式读取同一 `0.3.0` 候选包的 Skill 和工作流，验证 App 原生角色选择、双模型设计、双模型审查和模型不足路径。                                                                                                                                       | 候选包的自动发现、App 加载自定义用户角色。            |
| macOS 27.2 arm64 · Codex CLI `0.171.0-alpha.13` | 第三阶段 `0.2.2` 候选包的隔离安装、状态查询、从 `0.1.1` 手动归档升级及卸载。新会话自动发现插件，从安装版读取 Skill 和工作流，实测并行调查、单实施者、独立审查、修复与复审、只读审查、受限降级和差异变化后的续做。修订包通过默认两轮上限定向复验。 | CLI 取消后子任务的终态                                |
| macOS 27.2 arm64 · Codex App `26.1117.41037`    | 显式读取隔离安装的第三阶段 `0.2.2` 候选包 Skill 和工作流后，实测并行调查、单实施者、独立审查、修复与复审、只读审查和中断后子任务终态。第一阶段曾实测三个 Skill 的实际读取。                                                                       | 第三阶段候选包的 App 自动发现、实验效果和两轮上限复验 |
| macOS arm64 · Codex CLI `0.169.1`               | 第二阶段 `0.1.1` 的隔离接入、状态查询、卸载、本地引用及工作流验证。覆盖五个普通入口、显式选择、局部开发、只读审查、受限和续做场景。                                                                                                               | 宿主原生任务列表                                      |
| macOS arm64 · Codex CLI `0.169.0-alpha.11.1`    | 第一阶段 `0.1.0` 的接入、状态查询和卸载，以及三个 Skill 的普通请求和显式调用。                                                                                                                                                                    | 其他版本组合                                          |
| Linux／Windows                                  | Linux CI 已运行项目自动化检查。                                                                                                                                                                                                                   | 第三阶段的真实接入、入口加载和编排。                  |

首轮 A/B 效果适用于实际运行的 macOS arm64、Codex CLI `0.169.0-alpha.11.1`、`gpt-6.1-sol`、`high` 推理强度，以及报告中各题所列的包摘要和样本。[实验协议](experiments/README.md) · [第一阶段结果](experiments/reports/phase-1/README.md)

第二阶段实验在 macOS arm64 的 Codex CLI `0.169.1` 上使用 `0.1.1` 候选包，SHA-256 前 12 位为 `8352eb8ca9f0`。冻结题库的开发、修复和只读审查各运行三次，并与关闭 Praxis 和第一阶段启用的历史结果对照。[第二阶段结果](experiments/reports/phase-2/README.md) · [逐次数据](experiments/reports/phase-2/results.csv)

第三阶段实验使用从复验时的工作区打包的 `0.2.2` 候选包，包含当时未提交的 Skill 优化，SHA-256 前 12 位为 `2e32c0020fca`。用 `gpt-6.1-sol`、`high` 运行三道冻结题各三次，并与关闭 Praxis 和第二阶段的既有结果比较。[第三阶段结果](experiments/reports/phase-3/README.md) · [逐次数据](experiments/reports/phase-3/results.csv)

第四阶段用 `0.3.0` 候选包（SHA-256 前 12 位 `0ee633d7571c`）对 FE-03 的同模型与多模型独立审查各运行三次。App 与 CLI 的支持情况另有定向验收。[第四阶段结果](experiments/reports/phase-4/README.md) · [宿主验收](experiments/reports/phase-4/support.md)
