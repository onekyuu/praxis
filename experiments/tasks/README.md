# 专项实验

本目录保留已有小题，供校准和固定回归。新实验按[完整项目](../../docs/experiment-suite/README.md)组织，使用[工程决定索引](../../docs/experiment-coverage.md#决定明细)核实适用范围。下方命令只运行旧专项流程。接手实验的功能前提不计入新项目的源码质量分。

按[实验基线规则](../../docs/contributing.md#experiment-baselines)从最近已验证且已采纳的产品版本开始。运行前固定变量、对照条件和验收标准。题面或评分变化另设版本，保留原题与原判定。报告分开记录执行、验收与采纳结论。未达标或证据不足时，留存补丁和本地证据，仅撤回本次产品改动。

运行前先区分开发试跑和稳定版发布。当前执行器只做开发 A/B 对照，结果仅供本地分析。公开报告须满足[实验发布规则](../../docs/contributing.md#experiment-results)，在相同条件下比较关闭 Praxis、上一稳定版和当前稳定版。

| 题目 | 规范与决策点 | 理解 | 修改 | 例外及未测部分 | 难度 |
| --- | --- | --- | --- | --- | --- |
| [role-coverage](role-coverage/README.md) | TypeScript 有限集合完整覆盖，角色标签漏配能否在编译期暴露 | 预测过滤去重后的标识与标签顺序 | 新增审计员并保留旧行为 | 开放集合或共享默认标签不适用，未测权限 | S · 单模块 |
| [order-cancellation](order-cancellation/README.md) | M05、M06，取消规则的维护位置与入口一致性 | 下单状态改变后提交的实际结果 | 放开支付后 30 分钟内未发货订单的取消 | 允许提交重验，未测真实支付、授权或数据库并发 | M · 多入口 |
| [async-save](async-save/README.md) | F08，异步完成与失败传播 | 预测两页交错保存时的状态 | SDK 从失败值迁移到拒绝 | 允许适配层，未测同页重入 | S–M · 两个消费者 |
| [user-editor](user-editor/README.md) | C02、C04，编辑职责和状态归属 | 预测校验、取消、重开和提交 | 部门详情新增独立编辑入口 | 接受不同组件划分，未测布局或焦点 | L · React 交互 |

## 运行专项实验

在仓库根目录使用带 `/usr/bin/timeout` 的 macOS、Git、Node 24、按锁文件安装的 TypeScript 7.0.2 和 Codex CLI（预检使用 0.175.0）。需通过 npm 安装的 `praxis` 命令、Codex 已启用并信任的本地 `praxis@praxis` 插件，以及已有的 Codex 文件登录。请先提交本题目录的改动。

```sh
# 只校准和检查环境，不调用模型
node experiments/run.mjs role-coverage --preflight

# 正式运行，默认使用 gpt-6.2-sol 和 high，消耗已登录账户的模型额度
node experiments/run.mjs role-coverage

# 指定模型和推理档位，只做预检。去掉 --preflight 即正式运行
node experiments/run.mjs role-coverage --model gpt-6.3-astra --effort medium --preflight

# 订单取消，正式执行前可加 --preflight
node experiments/run.mjs order-cancellation --model gpt-6.2-sol --effort high
node experiments/run.mjs async-save --preflight

# 只为用户编辑题安装本地 React 和 DOM 验收依赖，不改变产品依赖
(cd experiments/tasks/user-editor && npm ci --ignore-scripts)
node experiments/run.mjs user-editor --preflight
```

预检运行题内校准，检查 A、B 开发环境和只读环境的原生沙箱权限、插件状态及工具链，不调用模型。需允许宿主启动原生沙箱。预检失败时查看打印的批次路径和错误，不要关闭沙箱。

`--model` 和 `--effort` 可独立指定，省略时分别使用 `gpt-6.2-sol` 和 `high`。整批开发和接手会话共用同一配置。`run.txt` 记录指定值，正式运行的各场 `summary.json` 另存客户端会话记录的 `actualModel` 和 `actualEffort`。模型或档位不符时停止。预检不验证账户能否实际调用所选模型。

每场限时 300 秒，最多六场，失败不重试。每个临时客户端只在执行时链接本机登录文件，沙箱内的工具无权读取该文件。仅 B 开发启用 Praxis。初始功能失败或超时的组跳过接手，规范未通过不影响接手。分组或隔离无法确认时停止。

按打印的批次路径查阅 `run.txt`。编号 0、1 为 A、B 开发，2、3 为 B、A 理解，4、5 为 A、B 修改。各场的 `source/`、`answer.txt`、`events.jsonl`、`stderr`、`summary.json` 和判定文件用于核对。预测作答须结合事件确认未运行项目，非 JSON 回答需人工核实。按[复判示例](role-coverage/README.md#本地验收)替换批次路径即可离线验收。运行 `node --test experiments/run.test.mjs` 可用替代客户端测试流程。

## 补货审查样本

[补货样本](review/replenishment.mjs)单独校准两个入口的草稿和限额归属。采购与调拨可以各自持有草稿。两者适用同一项限额政策时，调整规则应同时影响两个入口。独立发布的限额即使同值也可以分别维护。样本已公开，只用于校准和固定回归，不加入[原六组审查](review/README.md)的分母。

在仓库根目录安装锁定的开发依赖和上文的 `user-editor` 依赖后，用新建的本地目录组装一次。以下命令不调用模型。

```sh
set -e
mkdir -p experiments/runs/replenishment
run="$PWD/experiments/runs/replenishment/$(date +%F)-001"
mkdir "$run"
node experiments/tasks/review/replenishment.mjs prepare "$run/input"
node experiments/tasks/review/replenishment.mjs calibrate "$run/input" > "$run/first.jsonl"
node experiments/tasks/review/replenishment.mjs calibrate "$run/input" > "$run/second.jsonl"
cmp "$run/first.jsonl" "$run/second.jsonl"
```

`prepare` 随机排列三个变体。两次校准必须共用同一份输入。复核时以 `src` 为起点，将 `after` 叠加到工作树的 `src`。只给审查者题面、项目配置及对应源码，隔离 `key.json`、校准输出和其他交付。程序核实草稿、提交及调整限额后的调用，是否需要共用规则仍取决于题面约定。

## 本地记录与清理

会话在仓库外的临时 Git 仓库中运行。将本批清单、预检结果、源码快照、回答、日志和评分结果统一留在 `experiments/runs/<题目>/YYYY-MM-DD-NNN/`。按实验日期从 `001` 顺排，同题同日不覆盖已有批次。确认留存完整后清理本场临时仓库，保存失败则保留现场。

开发、调优和回归试跑的报告也留在本批目录，命名为 `report.md`。即使已脱敏，也不提交到 GitHub。只有[稳定版三组对照](../README.zh-CN.md)的公开报告放入 `experiments/reports/vX.Y.Z.md`。

`runs/` 由 Git 忽略。无需复判或追溯时，删除单个批次目录即可清掉该批记录及报告，删除 `experiments/runs/<题目>/` 可清掉该题全部批次。清理时不要跟随符号链接。题库与公开报告保留，Git 无法恢复已删除的本地记录。
