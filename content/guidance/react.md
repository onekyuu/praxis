# React

## 适用范围与版本

适用于 React 组件、Hooks 和 JSX。来源于 2026-11-30 核对的 react.dev 文档（站点当日标记 v19.3）；普通 Hooks 条款用于支持 Hooks 的项目，`use` 特例仅用于实际支持该 API 的版本。先检查 `package.json`、锁文件、React／React DOM 版本、框架客户端与服务端边界、React Compiler 及 ESLint 配置。以下拆分和风格建议允许项目合理覆盖；框架调用与生命周期契约不能由风格覆盖。涉及类型、模块补读 [TypeScript](typescript.md)，布局、样式与可访问性补读[前端通用](frontend.md)。

## 组件与 JSX 风格

### 组件命名与声明

**默认值。** 沿用目标目录的稳定组件写法；无明确约定时组件用 `PascalCase`，命名函数组件优先 `export function OrderSummary(props: OrderSummaryProps)`。React 的组件名称以大写开头区分内建标签；选择函数声明是 Praxis 风格默认值，项目统一箭头组件时沿用而不批量改写。[Thinking in React](https://react.dev/learn/thinking-in-react)支持组件组织机制；[Grafana 风格指南](https://github.com/grafana/grafana/blob/main/contribute/style-guides/frontend.md)是特定项目参考，不是 React 强制要求。检查同类导出、lint 和 formatter 的有效配置；类组件的保留或迁移按当前版本与任务范围判断。

### JSX 排版

**默认值。** 简短标签可一行；需要多行属性时每行一个，多行返回 JSX 用括号。先核对 formatter 的目标目录覆盖、忽略配置与现有同类文件，项目工具输出优先。[Airbnb React/JSX 指南](https://github.com/airbnb/javascript/blob/master/react/README.md)是风格参考，其早期类组件示例不代表当前 React 的实现要求；[旧版 React 贡献指南](https://legacy.reactjs.org/docs/how-to-contribute.html#style-guide)仅保留历史来源。三者均于 2026-11-30 核对，不因参考风格顺带迁移组件架构。

## 组件、状态与 Hooks

### C01

**条件性：按可命名 UI 职责划边界。** 对照界面、直接父子 JSX、数据来源和事件处理说明组件负责什么；简单容器或一行总价可留在父组件，不按行数拆分。项目已提供同职责组件时优先复用。[Thinking in React](https://react.dev/learn/thinking-in-react)建议按责任建立组件层级；何处提取是 Praxis 对当前语义和维护成本的判断，允许多种清楚的边界。

### C02

**条件性：独立能力值得提取。** 子区域有独立草稿、复杂交互、稳定复用或清晰领域职责时，考虑提取，例如地址编辑区拥有校验、保存与草稿生命周期。核对直接调用方、状态初始化、事件与错误归属，提取后应能独立解释接口。没有这些条件时可保留短 JSX。[Thinking in React](https://react.dev/learn/thinking-in-react)提供分层依据，Praxis 不将“有一段 JSX”当作必拆条件；项目路由或性能边界也可构成独立理由。

### C03

**条件性：拆分应隐藏复杂度。** 沿父子 Props 和回调追踪一次实际操作；若子组件只搬运大量父级局部变量、多层转发且没有领域职责，重新判断边界，可合回父组件。布局 slot、库适配或稳定公共接口是合理例外，应指出具体契约而非简单统计属性数。这是 Praxis 对 [React 组件分层](https://react.dev/learn/thinking-in-react)的工程应用，不是 React 禁止透传 Props。

### C04

**正确性：明确状态所有者与不同语义。** 沿读取和更新路径找到权威状态；可由 Props 或已有 state 得到的总价、过滤结果优先在渲染计算，避免双份状态失同步。独立编辑草稿、已提交快照有不同语义，可单独保存，但须说明初始化、提交、取消与上游变化的处理。检查 setter、父级数据源与同步 Effect。[React 状态结构](https://react.dev/learn/choosing-the-state-structure)建议减少冗余状态；具体草稿边界是 Praxis 的条件判断，项目状态库也须有同样清楚的所有者。

### C05

**条件性：Props 表达可用契约。** 同一组件若“只读”与“可编辑”需要不同属性，使用清晰的模式变体，避免布尔组合形成无法处理的状态；简单独立开关可保留。检查类型定义、默认值、所有直接调用方和分支，使用 TypeScript 时补读 [TS02](typescript.md#ts02)。依据为项目接口契约与 Praxis 的建模建议，React 本身不要求判别联合；由框架生成的接口可在边界适配而不改其协议。

### C06

**正确性：渲染幂等且无外部副作用。** 同样输入应得到同样结果，不在渲染中提交请求、写外部状态或直接修改 Props／state。检查组件函数与同步调用链，外部动作移到适当事件或 Effect；仅在本次渲染内新建且未逃逸对象上的局部修改允许保留。[React 纯度规则](https://react.dev/reference/rules/components-and-hooks-must-be-pure)明确这些机制。不能以“开发模式只多跑一次”为例外，项目缓存或初始化特例须符合所用 API 的契约。

### C07

**正确性：按实际 API 遵守 Hooks 调用规则。** 普通 Hooks 在组件或自定义 Hook 顶层调用，不放在条件、循环、事件或早退之后。[React 规则](https://react.dev/reference/rules)为上游依据；React 19 系列的 [`use`](https://react.dev/reference/react/use)可在循环或条件中调用，但仍限于组件或 Hook，且不能包在 `try/catch` 中，不能把此特例推广到 `useState`。检查锁定版本、调用上下文和 `eslint-plugin-react-hooks` 有效规则及诊断；旧版本无此 API 时不得引入。lint 沉默不证明服务端／客户端 API 适用。

### C08

**条件性：按能力提取 Hook。** 相关状态逻辑形成可命名能力、已有复用或独立生命周期时提取，如连接状态与订阅清理。核对 Hook 输入、返回值、每个使用者的状态隔离与依赖；一段局部状态可留组件，不例行搬进 `useXxx`。[React 自定义 Hooks](https://react.dev/learn/reusing-logic-with-custom-hooks)明确共享的是逻辑而非同一份 state；何时提取是 Praxis 判断，项目共享状态应经其 store／provider 明确实现。

### C09

**条件性：事件处理与外部同步分开。** 用户点击提交在事件处理器完成；与订阅、浏览器或外部连接同步才使用 Effect，不用 Effect 链计算普通派生值。核对 Effect 使用的响应式值与依赖、资源清理、卸载／依赖变化、请求乱序后的结果归属；取消或忽略过期结果依资源能力选择，不能仅省略依赖来阻止重跑。[React Effect 指南](https://react.dev/learn/you-might-not-need-an-effect)提供依据。项目数据层或框架已管理请求时优先用其契约，避免重复自建同步层。

### C10

**正确性：列表身份稳定。** 列表 `key` 来自数据，在同级唯一且同一项插入、删除、重排后保持不变；不在每次渲染随机生成。检查数据 ID 到 JSX key 的直接路径并走读局部输入状态是否仍属于同一记录。[React 列表文档](https://react.dev/learn/rendering-lists)是上游依据。确为不增删、不重排且无身份需求的固定序列可解释索引选择；可变列表不能以“目前看起来正常”为例外。受控输入和组件生命周期另见[受控输入与状态保留](#受控输入与状态保留)。

### 受控输入与状态保留

**正确性。** 受控文本输入提供稳定字符串 `value` 并同步处理 `onChange`，checkbox 用 `checked`；不能生命周期中无意切换受控与非受控。只读控件按对应契约明确声明。检查数据缺失时的初始值、事件写入与最终 DOM，依据为 [React input](https://react.dev/reference/react-dom/components/input)。组件状态由树位置、类型和 key 决定；渲染中重新定义组件会改变类型并重置状态，移到稳定定义处，明确需要重置时可使用变化的 key。核对父组件直接渲染路径及切换／重排，依据为[状态保留与重置](https://react.dev/learn/preserving-and-resetting-state)。项目表单库可管理这些细节，但必须查实际传入与身份契约。

### C11

**条件性：为具体问题使用记忆化。** `memo`、`useMemo`、`useCallback` 需要可解释的渲染成本或引用稳定性需求，不例行装饰所有组件。核对调用方比较／依赖、Profiler 或已有性能证据、缓存依赖与闭包；先保证无缓存时逻辑仍正确。[React memo](https://react.dev/reference/react/memo)明确优化不是保证，启用 React Compiler 时还要检查其配置和实际覆盖。简单廉价计算可直接执行；第三方接口依赖稳定回调时说明契约，不能把缓存当作资源生命周期管理。

## JSX 与渲染数据

### C12

**Praxis 默认值。** 本次新增或修改同一概念、同一结构的 JSX 项时，复用已有业务数据或定义具名集合，再遍历渲染。将本次引入的内联数组或逐项重复 JSX 改为这种写法。例如推荐等级使用 `recommendationLevels`，百分比刻度使用独立的 `percentageTicks`。目标目录对这个事项有明确相反约定时沿用项目写法。只改相邻文案时保留原有列表。复杂渲染分支先计算 `statusContent` 等具名结果，避免嵌套条件遮住语义。[React 列表指南](https://react.dev/learn/rendering-lists)支持数组渲染与 key 机制；是否命名、抽取数据是 Praxis 判断，不是 React 强制所有重复标签必须抽取。

写前找项目已有图例组件和等级定义，沿定义→映射→直接 JSX 检查一个模板是否完整；只读审查从改动的 JSX 反向追到数据与语义所有者，记录具体文件位置。少量“上传文件”“重置过滤器”“展开帮助”结构或交互各异的控件可直接写 JSX，逐项检查 handler、状态和可访问名称，而不制造带大量可选字段的万能配置。TypeScript 中每个枚举成员均需配置时，再用[有限集合完整覆盖](typescript.md#有限集合完整覆盖)检查；项目已有权威配置优先复用。

## 按改动检查

**条件性：检查与本次身份和状态变化匹配。** 可增删或重排的列表从受影响 UI 操作核对内容、局部 state 与记录对应；拆组件时沿 Props、事件和 setter 找唯一状态所有者，确认接口能独立说明职责，并核实切换、重排、重渲染是保留还是重置。依据为 C04、C10 和状态保留的上游机制；只读审查可给出源码路径和风险，不将未执行的 UI 检查写成通过。项目现有测试／检查优先，实际结果和限制按[验证规范](verification.md)记录。
