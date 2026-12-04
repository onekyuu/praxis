# Codex + GPT 源码对比

两份交付均从 `8ca7241` 开始，使用相同的 PC 管理端需求和模拟数据，主模型配置均为 `gpt-6.2-sol`、高推理档位。

| 组别 | 冻结交付 | Codex 客户端 | 源码 |
| --- | --- | --- | --- |
| A · 关闭 Praxis | run-01 · `cfa15d8` | `0.171.0-alpha.13.2` | [21 个文件](../../evidance/Codex+GPT/a/admin-web/) |
| B · 启用 Praxis | run-15 · `de8233e` | `0.173.0-alpha.4.1` | [44 个文件](../../evidance/Codex+GPT/b/admin-web/) |

**文件归属。** A 将表格、分页器、弹窗和 CSV 下载一起放在 `ui.tsx`。B 把公共 UI 和 CSV 分开放置，行程页与日志页共用下载实现，各自维护导出的列。调整 CSV 编码时能直接定位到共享模块。[A 的公共 UI](../../evidance/Codex+GPT/a/admin-web/src/ui.tsx) · [B 的 CSV 实现](../../evidance/Codex+GPT/b/admin-web/src/shared/lib/csv.ts) · [B 的行程页](../../evidance/Codex+GPT/b/admin-web/src/pages/schedules/Schedules.tsx) · [B 的日志页](../../evidance/Codex+GPT/b/admin-web/src/pages/logs/Logs.tsx)

**页面样式。** B 将单位页的两栏布局和窄屏断点放在页面目录，可在同一处修改。人员列表专用的 `.person-cell` 仍位于应用的全局样式表，共享与页面专属样式的区分只落实了一部分。[A 的应用样式](../../evidance/Codex+GPT/a/admin-web/src/styles.css) · [B 的单位页样式](../../evidance/Codex+GPT/b/admin-web/src/pages/directory/directory.css) · [B 的全局样式](../../evidance/Codex+GPT/b/admin-web/src/styles.css)

**用量。** 按首次开发任务至交付答复的唯一响应统计，计入主会话和关联的工具审批会话，缓存读取计入输入，推理计入输出。

| token | run-01 | run-15 |
| --- | ---: | ---: |
| 非缓存输入 | 118,291 | 238,080 |
| 缓存读取 | 4,499,840 | 11,688,320 |
| 输出 | 52,018 | 53,885 |
| 合计 | 4,670,149 | 11,980,285 |

两次交付的总用量相差 7,310,136 token（+156.53%）。两组各有一个样本，且客户端版本不同，归属与用量差异仅描述这两次交付。
