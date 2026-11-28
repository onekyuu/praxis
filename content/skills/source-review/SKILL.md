---
name: source-review
description: Use when reviewing a source diff for project conventions, maintainability, or code and test structure, including 审查源码、规范偏离、组件职责和数据来源。
---

# 源码审查

确认比较基准和待交付范围，纳入已修改、已暂存和拟交付的新增文件。从[规范索引](../../guidance/README.md)按目标模块选择条款，依照[项目约定与适用范围](../../guidance/implementation.md)核实覆盖项。单独调用时从候选源码和配置重建这些依据。

按[源码审查证据](../../guidance/verification.md)核对实际差异。机械规则引用该文件适用的工具诊断。语义规则从调用方追到实际使用的定义或数据，说明更改哪项规则会在哪里引起漏改。区分明确违规、条件性建议、合理例外与无法验证。

报告指出覆盖的版本和范围、发现所在文件和行、适用依据、源码关系及维护后果。证据不足时指出断点。只读请求交付报告；获准修正时复核受影响的最终差异。
