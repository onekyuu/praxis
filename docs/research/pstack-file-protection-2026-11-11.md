# pstack 安装与配置的用户文件保护

研究日期为 2026-11-11。pstack 源码固定在 `cursor/plugins` 的 `ae5650febf4320793844c12c4adaa937f417f8da`，manifest 版本为 `0.15.36`。结论来自源码与宿主公开文档，实际安装、更新和本地改动保留尚未实测。[插件 manifest](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/.cursor-plugin/plugin.json)

## 安装与更新

pstack 的常规安装由宿主处理。Cursor 使用 `/add-plugin pstack`。Claude Code 添加 `cursor/plugins` marketplace 后安装 `pstack@cursor-plugins`，更新也走宿主的插件命令。检查到的 pstack 安装入口和 manifest 没有逐文件检查、备份、合并或恢复的实现。Cursor 的公开插件文档说明了安装范围和管理方式，对修改过的插件缓存文件是否会保留没有给出保证。[pstack 安装说明](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/README.md#L10-L25) · [Cursor 插件文档](https://cursor.com/docs/plugins#installing-plugins)

## 显式配置时的写入边界

- **模型配置**。`setup-pstack` 读取已有专用规则文件，沿用已记录的角色选择，列出将移除的旧角色行，并在确认后按模板重写整份 `~/.cursor/rules/pstack-models.mdc`。Claude Code 适配说明同样要求整份重写其专用 `~/.claude/rules/pstack-models.md`，角色配置留在该文件。这里保留的是可以识别的配置值，手工注释及其他自定义内容没有逐项保留约定。[Cursor setup 步骤](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/skills/setup-pstack/SKILL.md#L13-L36) · [Claude Code 适配说明](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/docs/harness/claude-code.md)
- **Benny 项目配置**。用户主动运行这一可选流程时，Agent 把自动化包合并到项目的 `.cursor/automations/benny/`，保留目标独有的文件。源和目标同路径内容不同时，Agent 要查看差异并合并，归属不清时先停下来问用户。用户配置、映射和秘密放在包外。修改项目 `.cursor/settings.json` 时，Agent 要保留其他设置、插件和原有 JSONC 注释。保护规则写在安装指南里，由执行 setup 的 Agent 遵守。[Benny 安装说明](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/README.md#L4-L20) · [Benny Agent 操作约定](https://github.com/cursor/plugins/blob/ae5650febf4320793844c12c4adaa937f417f8da/pstack/automations/benny/FOR_AGENTS.md)

pstack 仓库还有一段可执行的发布生成脚本。正常运行时会重建 `harness/pstack/`，`--check` 会检查生成树和磁盘内容是否一致。它操作的是源码仓库里的生成目录，用户安装目录由前述宿主处理。[发布生成源码](https://raw.githubusercontent.com/cursor/plugins/ae5650febf4320793844c12c4adaa937f417f8da/scripts/generate-pstack-harness-trees.mjs)

## 对 praxis 的启发

pstack 的公开做法支持将可重建的专用产物与可编辑文件分开处理。专用文件可以在确认后整份重建，向用户目录或共享配置写入时则要维护已有内容。这给 praxis 的全量生成方案提供了一个边界清楚的参考。对于用户手工改过的生成插件文件是否保留，仍应由 praxis 自己的产品规格决定。
