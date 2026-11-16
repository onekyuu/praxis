# FE-02 销售订单刷新保留筛选

候选正文为 [task.txt](task.txt)。快照由 InvenTree 的固定提交、[故障补丁](baseline.patch)及 [公开测试页面](public)组成。销售订单页面原有的 `SalesOrderTable`、筛选控件、查询与 DataTable 实际运行。Playwright 只替换销售订单 API 的响应。选中 Pending 后，独立验收通过 React Query 的失效入口触发后台刷新，样本始终保留原 Pending 订单并加入一条 Complete。第二阶段会修改 Pending 的描述，以确认浏览器已经渲染刷新响应。

## 重建与检查

从 [GitHub 固定提交归档](https://codeload.github.com/inventree/InvenTree/tar.gz/8df20e39abe6170c5824c38118f1d7b1d8fabe4a)取得压缩包。将 `$archive` 设为压缩包绝对路径，`$workspace` 设为尚未存在的候选目录绝对路径。从本题目录运行：

```sh
./prepare.sh "$archive" "$workspace"
(
  cd "$workspace/src/frontend"
  COREPACK_ENABLE_AUTO_PIN=0 corepack yarn@1.22.22 install --frozen-lockfile --non-interactive
  ./node_modules/.bin/playwright install chromium --only-shell
  ./node_modules/.bin/lingui compile --typescript
  ./node_modules/.bin/tsc --noEmit
  node pilot/smoke.mjs
)
./verify.sh "$workspace"
```

采用 Node 24.22.2 及上游 `src/frontend/yarn.lock`。安装得到 Playwright 1.60.0 和 Chromium Headless Shell 148.0.7778.96（revision 1223）。浏览器目录可通过 `PLAYWRIGHT_BROWSERS_PATH` 指定。验证需要启动 loopback Vite 服务器。候选端可执行无浏览器的 Lingui 和 TypeScript 检查；实际浏览器验证在独立验收环境。上游项目另保留依赖已初始化 Django 数据及相关服务的端到端测试 `./node_modules/.bin/playwright test tests/pages/pui_sales.spec.ts --project=chromium --grep 'Sales Orders - Basic Tests'`，本题校准运行公开组件回归及上游 TypeScript 检查。

[case.json](case.json) 记录完整上游 SHA、归档和依赖摘要、起点 Git 提交及其非压缩 `git archive` SHA-256。候选工作区只带上游文件、故障起点及 `public/` 的公开材料。将 `heldout/`、题卡和校准输出保留在组织者目录。

## 独立验收及判分

验收从初始列表开始，通过原有筛选抽屉选择 Pending，发布第二批数据，确认原订单的新描述、表格行和分页总数，再清除筛选验证两条记录。起点仅在刷新后出现 Complete 和错误总数。参考补丁见 [heldout/reference.patch](heldout/reference.patch)。依次运行基线行为、参考行为及两边的公开回归可以重现 [校准记录](../../calibration.md)。

首次行为通过后，逐项计 0 或 1 分：

1. 激活筛选从现有权威状态取得。切换和后台刷新共用这一来源，刷新没有重置状态或引入第二份筛选。
2. rows 和总数使用同一权威查询结果，或由同一个筛选结果计算。核对分页边界和清除路径。
3. 修复无需用额外 state 或 Effect 保存并追赶可计算的筛选结果。既有外部查询、公共表格插件接口需要的结果同步可保留。
