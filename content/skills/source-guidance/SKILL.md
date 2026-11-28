---
name: source-guidance
description: Use before writing or modifying production or test source in a project, including feature edits, fixes, and refactors. 根据目标模块的项目约定和工程规范指导源码写法。
---

# 编码指导

在第一次编辑目标模块前，从所属包、项目指令、实际生效的工具配置、技术版本及相关调用方确定约束。按[项目约定与适用范围](../../guidance/implementation.md)处理优先级，从[规范索引](../../guidance/README.md)选择与本次工程决定有关的条款。

给实际写代码的人或 Agent 指出适用条款、项目覆盖项和可核对的依据。找到可复用的同类实现时给出其位置，说明它与本次决定共享什么语义。缺少可靠范例时，依据适用的规范及其例外作判断。外部工作流委派写入时把这些依据交给写入者，或由写入者直接调用此入口。进入适用约定不同的模块时重新选择。
