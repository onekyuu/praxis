# React

任务涉及 TypeScript／JavaScript 类型、模块或实现约定时，按[规范索引](README.md)补读 TypeScript。任务涉及网页布局、样式或可访问性时，补读前端通用专项。

## 组件与 JSX 风格

**默认值。** 沿用项目的组件写法和 JSX 格式。缺少明确约定时，采用以下写法。

- 组件名使用 `PascalCase`。新建命名函数组件时优先用函数声明，例如 `export function OrderSummary(props: OrderSummaryProps)`。
- 简短的 JSX 标签可以写在一行。属性需要换行时，每行放一个属性，多行 JSX 返回值用括号包裹。

组件声明可参考 Grafana，组件命名和 JSX 排版可参考 Airbnb。Airbnb 的类组件示例对应早期 React，组件实现应按项目所用版本选择。React 的旧版贡献指南也把 Airbnb 作为代码风格参考。[Grafana Frontend Style Guide](https://github.com/grafana/grafana/blob/main/contribute/style-guides/frontend.md) · [Airbnb React/JSX Style Guide](https://github.com/airbnb/javascript/blob/master/react/README.md) · [React 旧版贡献指南](https://legacy.reactjs.org/docs/how-to-contribute.html#style-guide)

## 组件、状态与 Hooks

**正确性**：状态有明确所有者，可从 Props 或现有状态计算的值优先派生；独立编辑草稿等不同语义的状态需单独说明。渲染保持幂等，不产生外部副作用，不直接修改 Props、state 或外部可变对象。遵守项目所用 React 版本的 Hooks 规则；普通 Hooks 在组件或自定义 Hook 顶层调用，具有专门规则的 API 按对应版本契约处理。

**条件性**：按可命名的 UI 职责、数据、交互和复用边界划分组件。独立状态、复杂交互、稳定复用或清楚领域职责值得提取；简单容器、短 JSX 可以留在父组件。子组件只转发大量父组件局部细节、增加多层 Props 传递却没有隐藏复杂度时，重新评估拆分。Props 表达使用契约，互斥模式用明确变体表示。

例如订单编辑区同时包含独立的地址校验与保存交互时，可提取地址编辑组件，使草稿和校验有清楚所有者；一行带格式的总价显示直接保留，无需仅按 JSX 行数抽组件。相关状态逻辑构成可命名能力、被复用或有独立生命周期时才提取 Hook，不把所有状态例行搬入 `useXxx`。

用户动作在事件处理处完成，与外部系统同步时使用 Effect，处理依赖、清理和过期结果。受控输入和生命周期按框架契约处理，检查渲染中重复定义组件带来的状态重置。`memo`、`useMemo`、`useCallback` 基于可解释的性能问题或引用稳定性契约使用。

## JSX 与渲染数据

**条件性。** 一组列表项结构相同、只有内容或属性不同时，可将差异放在数据中，共用一份 JSX。少量元素各有独立的结构或交互时，直接写 JSX 更容易看清行为。使用 TypeScript 且每个枚举成员都需要对应配置时，按 [TypeScript 规范](typescript.md)检查映射是否完整。

**正确性。** 列表的 `key` 来自数据，在同级中唯一。同一项在插入、删除或重排后仍使用原有的 `key`。

## 按改动检查

- 改动可增删或重排的列表时，从界面验证受影响的操作，核对内容和局部状态是否仍对应正确的条目。
- 拆组件或调整状态时，沿 Props 与事件处理找到唯一的状态所有者。检查子组件的接口是否能独立说明职责，并验证本次改动涉及的切换、重排或重渲染是否按预期保留或重置状态。
