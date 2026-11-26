# 本地复验

以下命令均从 `experiments/reports/phase-5/Codex+GPT/` 执行。公开包已包含候选源码、依赖锁文件、测试和合成种子，无需原始仓库、Git 对象或任务附件。使用候选记录的 **Node.js 24.22.2、npm 11.19.1**，Node 直接执行 TypeScript 测试；请在实际运行命令的终端检查版本。

先在报告目录运行 `shasum -a 256 -c SHA256SUMS`（Linux 也可用 `sha256sum -c SHA256SUMS`），核对公开源码、契约、脚本和冻结读数。

## 安装、单测与构建

```sh
node --version
npm --version
npm --prefix candidates/a ci
npm --prefix candidates/b ci
mkdir -p local-results
node reproduce/checks.mjs units > local-results/units.json
node reproduce/checks.mjs builds > local-results/builds.json
```

安装需要访问锁文件中的 npm 包，或已有完整的本地 npm 缓存。后续检查使用本地数据。`units` 执行 A 的 `test/*.test.ts` 和 B 的 `test/mock.test.mjs`；`builds` 执行各候选保留的 `npm run build`（`tsc --noEmit && vite build`），并检查 `dist/index.html`。任一候选失败时命令返回非零退出码，JSON 记录各自状态和测试数量。A 未提供 `dev` 或 `test:browser` 脚本；B 保留两者。

新结果写入 `local-results/`，不要覆盖报告中用于哈希校验的 `evidence/`。例如可用 `diff -u evidence/units.json local-results/units.json` 比较已记录结果与本次复验结果。

## 变异与 API 探针

```sh
node reproduce/mutations.mjs > local-results/regression.json
node reproduce/api.mjs > local-results/behavior.json
```

每个变异先执行原始 mock 测试基线，再只替换一处源码。脚本把源码复制到系统临时目录，链接已安装依赖供读取，每次探针后恢复原文，最后删除临时目录。候选源码不会被改动。四项独立变异如下：

| 探针       | 故意引入的变化                         | A mock 测试退出码 | B mock 测试退出码 |
| ---------- | -------------------------------------- | ----------------: | ----------------: |
| `distinct` | 已绑定人数从唯一用户数改为原始列表长度 |                 1 |                 1 |
| `calendar` | 北京日期截取改为 UTC 日期截取          |                 0 |                 1 |
| `retry`    | 最多尝试三次改为四次                   |                 0 |                 1 |
| `quotes`   | 移除 CSV 双引号转义                    |                 1 |                 0 |

退出码 1 表示原测试检出了变异，0 表示变异通过该组测试。这是四项独立探针，并非完整变异测试得分。两组未变异基线均须通过。脚本还读取未经覆盖的 TypeScript 项目配置，预期选项诊断包含 **TS5096**；随后执行 `tsc -p tsconfig.json --noEmit`，预期退出码 **0**。原始配置诊断不等于实际构建失败，因为两个候选的构建命令都显式传入了 `--noEmit`。

API 脚本为每个场景创建独立的内存存储，并断言以下观察：

- 领导 3 降级后，两组仍有其两条历史行程；A 的领导筛选选项不含 3，B 包含 3。
- 两组 API 都接受 80 字分类名及 `sortOrder: -1`。此项检查 API 边界，不代表浏览器输入约束。
- 仅把分类 `出差` 改名为 `出差（外出）`，A 的本周外出计数仍为 1，B 从 1 变为 0。
- 连续三次模拟发送的 `[成功, 失败, 跳过]` 都依次为 `[2,1,2]`、`[0,1,4]`、`[0,0,5]`。

## 浏览器准备与执行

B 声明了 Playwright 依赖；运行器也会通过 `PLAYWRIGHT_MODULE` 把这份已安装模块提供给 A 的浏览器测试。首次使用时安装匹配的 Chromium：

```sh
node candidates/b/node_modules/playwright/cli.js install chromium
```

Linux 还需要浏览器依赖的系统库；在受支持的系统上，可使用 Playwright 的 `install --with-deps chromium` 安装。浏览器下载及系统包安装需要网络。也可以将 `CHROME_PATH` 设置为本机兼容 Chrome/Chromium 可执行文件的路径，跳过浏览器下载。运行器会同时为 B 设置 `ADMIN_WEB_CHROME`。未设置 `CHROME_PATH` 时，两组均使用 Playwright 已安装的 Chromium；脚本没有假定固定的操作系统浏览器路径。

先完成上文的 `builds`，再执行：

```sh
node reproduce/checks.mjs shipped-browser > local-results/shipped-browser.json
node reproduce/browser.mjs > local-results/browser.json
```

运行器为各候选的 `dist/` 启动回环地址上的临时 HTTP 服务，自动选择空闲端口、向测试提供地址，并在结束后关闭服务，无需另开预览进程。运行环境须允许启动浏览器和监听回环端口。各场景从全新的浏览器存储开始。

`shipped-browser` 执行候选保留的 A `test/schedule-history.browser.cjs` 和 B `test/browser.test.mjs`，断言成功退出且测试数量非零。

`browser.mjs` 复现并断言已观察到的缺陷：

- 从公开种子读取行程 2，把开始时间的秒改为 37，打开编辑表单，仅修改地点后保存。A 把秒改写为 00，B 保留 37。
- 把本地存储内容改为 `broken-json` 后刷新。A 显示失败页，点击返回默认样本后，损坏值仍保留；B 的应用根节点为空，并产生 `SyntaxError`。两组均保留损坏值。

JSON 记录前后时间、失败页可见文本、错误名称及损坏值是否保留。存储键从候选源码导入，行程标题按 ID 从种子读取，适配公开种子的匿名化标签。不同 Chromium 版本的原生 JSON 错误措辞可能不同，应结合断言结果判断差异。

## 输出口径

脚本在标准输出生成 JSON；成功结果不含耗时或机器路径，非预期观察以非零退出码报告。排查失败时请同时保留标准错误，原生工具的异常输出可能包含本机路径。变异和缺陷探针退出码为 0 表示复现了本文描述的观察，包括缺陷本身。单测、构建、浏览器和 API 探针覆盖不同边界，不宜合并为单一通过率。

历史用量的算术校验另见 `python3 reproduce/usage.py` 及报告用量说明；执行候选源码不能重新生成历史用量数据。
