# Kepler.gl 示例应用说明

本目录是 Kepler.gl 的独立 TypeScript 示例。改动围绕请求涉及的组件。优先复用现有 Kepler.gl 组件、工厂和 Redux actions。

- TypeScript / TSX 采用两个空格缩进、单引号、语句末尾分号、无结尾逗号和无括号空格的对象解构。
- 可观察行为有相应测试。先找最接近的现有测试，并断言用户可观察到的结果。
- 运行 `npm run typecheck` 和 `npm test` 验证类型、构建及 Kepler.gl reducer 中的图层切换，并报告实际结果。
