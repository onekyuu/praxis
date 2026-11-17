# TypeScript／JavaScript

本专项补充任务已读取的通用规范，不代替[数据边界](boundaries.md)、[文件模块](modules.md)或[行为验证](verification.md)。

## 正确性

- 外部未知值从 `unknown` 经实际检查收窄。`any`、类型断言、非空断言与类型守卫的声明本身都不是验证证据；必要互操作局部说明依据，检查守卫实现是否真的满足谓词。
- 模块语法、导入路径、类型导入和执行语义遵守项目编译配置与运行时。用实际构建和运行检查兼容性，不只看编辑器没有报错。

## 条件性

互斥状态用有判别字段的联合类型表达，新增变体时检查相关分支是否完整。避免以全可选字段对象表示所有阶段，让调用方猜测哪些字段可以同时存在。

新增或修改有限集合的消费逻辑时，若每个成员都需要对应配置或处理，从权威定义派生成员类型，用 `satisfies Record<Key, Value>` 或穷尽分支让编译器发现遗漏。共享默认处理须有明确的业务约定。

## 默认值与项目优先

沿用项目的命名、格式和模块约定。缺少明确约定时，采用以下写法。

- 变量、参数和函数使用 `camelCase`，类、接口和类型别名使用 `PascalCase`。
- 普通命名函数优先用 `function` 声明，短回调用箭头函数。需要特定 `this` 行为时，按调用契约选择写法。
- 当跨模块调用方依赖特定的返回形状，且实现改动可能改变推断结果时，显式标注这部分公开契约。清楚的局部类型交给推断。

例如项目规定 `export const parseOrder = (...) => ...`，并使用 `orderParser.ts` 命名时，新增同类解析器沿用它；不为默认函数声明或文件命名偏好批量迁移现有接口。

命名、函数写法和源码组织可参考 Google 的 TS／JS 指南及 Airbnb 的 JavaScript 指南。Google 的旧版纯 JavaScript 指南已停止更新，页面指向 TS／JS 指南。[Google TS/JS Style Guide](https://google.github.io/styleguide/tsguide.html) · [Airbnb JavaScript Style Guide](https://github.com/airbnb/javascript) · [Google 旧版 JavaScript 指南](https://google.github.io/styleguide/jsguide.html)

## 按改动检查

- 修改类型守卫或解析函数时，从入口用合法值和接近合法但应拒绝的输入检查实际结果，例如字段值类型错误的对象。对照谓词逐项核对运行时条件。
- 修改公开类型或增加变体时，检查现有调用方和分支对新旧形状的处理，并运行项目的类型检查。涉及模块加载或导入语义时，检查实际产物能否通过相关入口运行。
- 对需要完整覆盖的映射或分支，确认新增成员后缺少对应配置或处理会触发类型错误。
