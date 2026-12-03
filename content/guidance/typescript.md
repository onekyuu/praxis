# TypeScript／JavaScript

## 适用范围与版本

本专项补充[数据边界](boundaries.md)、[文件模块](modules.md)及[行为验证](verification.md)。来源核对于 2026-11-30；适用项目锁定的 TS／JS 工具链，不假定采用最新编译器。先读 `package.json`、锁文件、目标目录的 `tsconfig` 及 `extends`、lint／formatter、运行时版本与构建脚本；记录实际生效的配置。风格允许项目覆盖，运行时校验和模块加载语义不能由风格偏好替代。

## 正确性

### TS01

**正确性：未知值通过实际检查收窄。** 网络、文件或不可信库返回值先视为 `unknown`，按使用契约检查后再进入内部模型。`any`、`as`、非空断言和返回 `value is Order` 的声明本身都不检查值；必要互操作可局部断言，但须指出已验证条件或库契约，不能把断言当作入口校验。上游 [Narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)说明控制流与谓词收窄；边界信任策略是 Praxis 对该机制的应用。检查守卫每个运行时分支、谓词承诺的全部必需字段，以及目标 `strictNullChecks` 等有效配置。

走读 `isOrder(value: unknown): value is { id: string }`：先拒绝 `null`，确认对象，再实际判断 `id` 为字符串；仅检查 `'id' in value` 不能排除 `{ id: 42 }`。从解析入口用合法对象、`null`、错误字段类型核对结果，追踪通过守卫后的消费代码是否依赖更多字段。TS 版本间推断能力变化不替代这些运行时条件；纯 JS 也须校验，可用项目已有校验器而不重复实现。

### TS05

**正确性：模块写法匹配实际宿主。** 核对 `module`、`moduleResolution`、`target`、`verbatimModuleSyntax`、`paths`、包的 `type`／`exports`、文件扩展名及实际 loader／bundler；`paths` 的编辑器解析成功不等于运行时会重写路径。类型依赖按所用版本与发射策略采用 `import type`，有副作用的导入不能被误删。依据为 [TypeScript 模块参考](https://www.typescriptlang.org/docs/handbook/modules/reference.html)；`import type` 需 TS 3.8+，`verbatimModuleSyntax` 需 TS 5.0+，更早工具链按其对应选项处理。项目工具约定可以决定 ESM／CJS 方案，不能忽略实际加载错误。检查构建产物和目标入口运行，类型检查通过仅证明静态层。

## 条件性

### TS02

**条件性：互斥状态使用清晰变体。** 加载、成功、失败的数据约束不同，优先判别联合而非全可选字段对象；新增变体检查所有直接消费者与分支，适合时用 `never` 穷尽检查。各字段确实彼此独立可选时可保留普通对象。上游 [Narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)说明判别联合与穷尽机制，是否采用该模型是 Praxis 对业务互斥关系的判断。核对状态转换、调用方、`strictNullChecks`、返回类型与类型检查诊断，不把默认分支吞掉新变体当作完整处理。

### 有限集合完整覆盖

**条件性。** 每个等级或枚举成员都需配置／处理时，从权威定义派生成员类型，用 `satisfies Record<Key, Value>` 或穷尽分支暴露遗漏；不要另写一份可能漂移的字符串联合。`satisfies` 于 TS 4.9 引入，见 [4.9 发布说明](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-9.html)；旧版可用显式 `Record` 注解或穷尽函数，不能直接复制不支持的语法。Praxis 建议在需完整覆盖时采用此机制；开放集合或业务明确共享默认处理时可保留 fallback，但须指出其契约。检查定义、映射、直接渲染／调用路径；临时增加成员而漏配置时应有类型错误，记录该诊断，不能只看当前已完整的表能通过。

## 默认值与项目优先

### 命名与约定覆盖

**默认值。** 变量、参数、函数使用 `camelCase`，类、接口、类型别名使用 `PascalCase`。先读目标目录命名规范、lint 覆盖与健康同类实现；协议字段、兼容公开名称及生成代码保留契约，在需要处转换。项目规定 `export const parseOrder = (...) => ...` 且文件为 `orderParser.ts` 时，同类解析器沿用，不为默认函数声明或文件命名偏好迁移接口。

Praxis 的前端 TS／JS 语言风格以 Google TS/JS Style Guide 为主要来源，采用的规则及例外以随包正文为准。命名与函数声明见本页，文件命名及导出见 [L04](modules.md#l04)、[L05](modules.md#l05)，机械排版见 [W03](writing.md#w03)。Airbnb 的条款只在 Praxis 正文明列采纳时适用。项目协议、框架入口、模块加载方式和目标语言版本仍按其实际契约处理。[Google TS/JS Style Guide](https://google.github.io/styleguide/tsguide.html)

### 前端局部变量声明

前端 TS／JS 新增局部绑定时，默认使用 `const`；同一绑定需要重新赋值时使用 `let`。每条声明只引入一个变量，解构同一来源的值可以在一条声明中完成。对象属性会变化，本身不要求将持有对象的绑定声明为 `let`。[Google 局部变量声明](https://google.github.io/styleguide/tsguide.html#local-variable-declarations)

### TS03

**默认值：稳定公开契约，保留有效推断。** 跨模块调用方依赖特定返回形状且实现改动可能改变推断时，显式标注公开返回契约；清楚的局部变量无需重复注解。检查导出签名、生成声明（若发布）及实际消费者，避免意外泄漏内部类型。项目 lint 要求公共返回类型时沿用，内部短函数可继续推断。[Google TS/JS 风格指南](https://google.github.io/styleguide/tsguide.html)为参考，选择何处标注是 Praxis 默认值，不是 TypeScript 要求每个函数都有显式返回类型；使用的类型语法须受项目 TS 版本支持。

### TS04

**默认值：函数写法受调用语义约束。** 普通命名函数优先 `function`，短回调用箭头；项目已有统一声明风格优先。检查 `this` 来源、是否需要动态接收者或词法捕获、提升行为及初始化顺序，不能仅为排版替换写法。[Google TS/JS 风格指南](https://google.github.io/styleguide/tsguide.html)说明函数与箭头的使用情境；Praxis 的偏好不能覆盖 JS 执行语义。事件 API、类成员、工具生成或项目规定的箭头导出是合理例外，引用对应调用方说明理由。

## 按改动检查

**正确性：检查实际边界和消费者。** 守卫／解析改动执行合法及近似合法但应拒绝的输入，逐项对照谓词；公开类型／新变体检查已有调用方和分支并运行所属包类型检查；完整映射检查新增成员遗漏是否报错；导入改动检查实际产物从目标入口加载。采用项目锁定编译器和现有命令，未跑某层时写明未验证。上述是 Praxis 对 TS01、TS02、TS05 和完整覆盖的证据要求，编辑器无诊断不替代运行结果。
