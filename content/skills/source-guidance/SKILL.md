---
name: source-guidance
description: Use before editing production or test source, including delegated implementation, or when asked for read-only coding guidance.
---

# 编码指导

实际写入者在首次修改每个目标模块前，先看目标文件、相关定义和直接调用方，确认所属包及目标目录生效的项目指令、版本和配置。按本次要做的工程决定从[规范索引](../../guidance/README.md)读到适用小节正文。按[项目约定](../../guidance/implementation.md)逐项判断哪些已有约定，哪些用随包默认值补足。只改格式时核对生效的 formatter 配置即可。

搜索用来定位条款，固定行数的结果可能截断正文。找到适用标题后，从该标题读到下一个同级或更高层标题之前，或读到文件末尾。显式指导在答复前读完，普通编码和委派由实际写入者在首次写入前取得完整小节。

委派时，把目标、适用正文、配置或调用位置及相关例外交给接手者，或把可访问的入口路径交给接手者，让其在首次编辑前自行选读。改动跨入新模块或引入新的工程决定时，补查相应约定。

单独索取指导时，保持工作区只读，直接说明建议写法、本地依据和例外。实现任务中将指导用于改动，交付前按[源码审查](../source-review/SKILL.md)核对最终差异。
