# 短流程对照

从公开 more-itertools 历史选择三个未用于 Praxis 规则开发的功能，在各自提交的第一父版本上重做。请求、顺序及提交见 plan.json。每项每组两次，共六对，同一项目、模型、推理档位、Python、权限和时间预算。两次重复调换先后，按表串行运行。两组均显式调用 develop，只比较入口被选中后的表现。

B 使用本次工作区内容。A 只回退 develop 的 Skill 和工作流到精简前的文本，共享规范、前一轮规则清理等均相同。恢复补丁以 B 为起点。生成插件后保存内容摘要及实际读取证据。

首次交付指独立新会话的首次最终答复与该时刻的工作区。没有验收反馈或二次修复。独立行为检查（accept.py）、公开类型声明、不可由候选替换的原套件、候选套件和回归测试有效性分别记录。回归测试须在交付版通过，单独将候选的测试改动置于父版本时因该功能缺失而失败。行为、类型、原套件、候选套件和有效回归均通过算完整交付，再核对改动范围。环境故障另记，仅重试未获得有效执行的基础设施故障，保留原始尝试。

墙钟从启动候选到首次会话结束，含候选自行运行检查的时间，独立评分另计。token 取该会话输入加输出，缓存输入已包含在输入中。记录每次原始值、配对差值和相对变化。主比较看完整交付率、六个配对中变化的方向及幅度；三道同库小题不支持跨语言或普遍因果推断。

## 复跑

在 macOS 上使用 Node 24、构建后的 Praxis、Homebrew Python 3.11 和已登录的 Codex CLI。以本批 B 版内容为起点，将公开上游克隆到业务工作区以外。给 `prepare` 传入一个新的私有临时目录和包含表中提交的本地仓库，再给 `run` 传入同一临时目录。输出位置为 `experiments/runs/short-flow-heldout-01`；在新检出中复跑，以保留已有尝试。上游测试及隐藏断言均通过后再使用相应评分项。失败与正常路径按前文口径分别判定。

```sh
python3 experiments/plans/short-flow-heldout-01/run.py prepare "$study_tmp" --repo "$upstream_clone"
python3 experiments/plans/short-flow-heldout-01/run.py run "$study_tmp"
```

需要独立复核时，执行下列命令。它从每个任务的父版本重新应用已交付补丁，逐字节核对差异，再用候选沙箱中的 Python 执行相同验收。结果写入对应尝试下的 `verified/`，原始记录保留。

```sh
python3 experiments/plans/short-flow-heldout-01/run.py regrade "$study_tmp"
```
