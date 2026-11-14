# praxis

praxis 为当前 Coding Agent 模型提供可按任务读取的工程与代码规范，帮助功能开发、缺陷修复和代码审查遵循业务项目约定，并交付实际验证证据。

规范正文与统一索引位于 `content/guidance/`，三个任务入口位于 `content/skills/`。CLI 仍为初始化示例，安装、状态查询、移除及私人 `.tgz` 分发尚未实现；此处不提供可运行的安装命令。

## 三个任务入口

| 入口                                       | 适用请求                                 | 交付                                                             |
| ------------------------------------------ | ---------------------------------------- | ---------------------------------------------------------------- |
| [develop](content/skills/develop/SKILL.md) | 新增功能、实现需求、改变行为或重构       | 范围内的代码改动及实际验证结果                                   |
| [debug](content/skills/debug/SKILL.md)     | 报错、功能异常、回归、性能问题或缺陷修复 | 复现与根因证据、修复及回归结果                                   |
| [review](content/skills/review/SKILL.md)   | 审查提交、分支、PR 或工作区改动          | 按影响排序、附位置和触发条件的问题报告；默认只读，已获授权才修复 |

入口描述面向宿主对普通请求的匹配，同时保留用户显式调用的用途。内容文件存在不代表宿主已发现或加载入口；真实匹配、安装后调用和任务效果仍需后续验收，不能承诺每次自动触发。

三个入口均由当前会话模型执行，自检属于同一模型检查；不依赖子 Agent、多模型、独立上下文审查或自动修复 hooks。

## 按需读取与项目约定

入口先读取[通用实施要求](content/guidance/implementation.md)，再按任务涉及的内容选择[书写](content/guidance/writing.md)、[设计拆分](content/guidance/design.md)、[文件模块](content/guidance/modules.md)、[数据错误边界](content/guidance/boundaries.md)和[验证](content/guidance/verification.md)。正文保持一份，不要求每次全量加载。

接口、权限和后台任务按需读取[后端服务](content/guidance/backend.md)。涉及查询、事务、表结构或迁移时读取[关系型数据库](content/guidance/database.md)。

安装方案以客户端为选择单位。第一阶段只支持 Codex，安装同一套 `develop`、`debug`、`review` 入口，以及完整规范和统一索引。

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

当前基础测试在真实临时目录中读写文件，通过独立进程导入编译后的 ESM 入口，验证交互取消的退出码及目录清理，不修改真实个人配置。此测试用于确认运行基线，不作为新增产品行为的 TDD 红灯证据；后续行为实现按任务中的 RED／GREEN 要求推进。

## 安装预览

安装时用户选择目标客户端。第一阶段支持 Codex，选中后将部署 `develop`、`debug`、`review` 三个 Skills，以及一份完整的 14 个规范主题和统一索引。Codex 插件的规范正文和索引都位于 `references/guidance/`，任务运行时按需读取。

摘要在确认前展示以下信息。

| 字段                        | 含义                                                                       |
| --------------------------- | -------------------------------------------------------------------------- |
| `client`、`targetDirectory` | 目标客户端和本机插件目录                                                   |
| `entries`、`resources`      | 三个任务入口及它们与规范正文的完整资源清单                                 |
| `deployment`、`hostActions` | 拟创建、替换或移除的产物，以及拟执行的 Codex 来源和插件操作                |
| `limitations`、`conflicts`  | 宿主兼容性限制及归属冲突，例如目标目录归属不明、同名来源冲突或共享来源占用 |
| `clearsLocalFiles`          | 替换或移除专用插件目录会清除其中的手工修改和额外文件                       |

预览只读检查目标路径和宿主状态。首次安装的摘要生成后，目标目录仍不存在，已有宿主配置保持原样。替换、移除和冲突场景也保留已有文件。请将需要保留的个性化配置放在生成目录之外。

目前可运行[资源解析测试](tests/installation/selection.test.ts)和[只读预览测试](tests/installation/plan.test.ts)。预览测试使用真实临时目录和注入的宿主状态；正式安装命令、Codex 接入和 `.tgz` 分发仍在开发中。

```sh
pnpm test tests/installation/selection.test.js tests/installation/plan.test.js
```

规范和 Skills 独立编写，pstack 仅作为已有研究的参考；阅读和执行正文不要求下载或访问它。已完成开发、缺陷修复和只读审查三个隔离样例的单次对照试用，验证了显式读取入口后的代码、报告及检查结果；这不能证明稳定质量提升，真实插件接入、自动匹配及跨平台效果仍未验收。

[实用性对照实验](experiments/README.md)记录启用与关闭 praxis 的比较方法、验收标准和可复核证据的归档要求。
