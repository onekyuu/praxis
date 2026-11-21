---
name: verify
description: Use when the user wants to run checks or verify an existing patch, artifact, or behavior against acceptance criteria, including 运行已有检查、验收补丁、核对交付结果。
---

# 结果验证

当前会话模型核查用户指定对象的验收条件。先读[通用实施要求](../../guidance/implementation.md)、[验证规范](../../guidance/verification.md)和[验证工作流](../../workflows/verify.md)。用户另要求独立审查时，由审查流程承接该步骤。涉及技术约定时按[规范索引](../../guidance/README.md)选读。

用项目已有检查交付实际命令、被检对象、结果和未验证项。遇到失败时报告证据。选择只读检查或在隔离环境中运行可能产生写入的检查，保持业务文件与外部状态。
