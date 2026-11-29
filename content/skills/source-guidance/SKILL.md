---
name: source-guidance
description: Use before the first edit to production or test source in a module. 指导实际写入者选取项目规则，也适用于向接手者交接条款或单独咨询源码写法。
---

# 编码指导

确定目标文件后，在该模块首次编辑前，由实际写入者核对所属包、项目指令、生效配置和直接相关的调用方。从[规范索引](../../guidance/README.md)按本次工程决定读取适用小节。按照[项目约定与适用范围](../../guidance/implementation.md)指出应沿用的配置或接口位置、适用例外，以及能说明同一语义的本地范例。仅调整格式时，找到覆盖目标文件的 formatter 配置即可。

委派时，把目标文件、所选小节的同版正文、包版本、正文摘要、项目依据和例外交给接手者。写入者核实后在当前任务中登记这份选择。只收到链接、编号或截断正文时，先从索引补读。由接手者决定目标模块时，在委派消息中指定由接手者在首次编辑前调用本入口。跨入约定不同的包，或原配置、条款发生变化时，按新的目标路径重新选取。

交付的指导应让写入者知道在何处按哪条约定修改。为后续审查保留各模块的选择和依据。单独咨询写法时，交付指导即完成。

宿主提供插件根目录和 `PRAXIS_HOOK_CONTEXT` 时，从该插件调用 `node hooks/record.mjs`，通过标准输入提交 `type: "guidance"`、目标 `module`、生效的 `policy` 和所选 `rules`。每条提交 `section`、包 `version`、正文 SHA-256 `digest`、实际取得的 `body`、项目依据 `project` 及适用的 `exception`。缺少宿主关联或登记失败时，把指导直接交给写入者并说明登记缺口。
