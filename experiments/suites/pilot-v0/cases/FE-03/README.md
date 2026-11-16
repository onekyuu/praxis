# FE-03 销售订单状态徽标审查

候选正文为 [task.txt](task.txt)。快照由 InvenTree 固定提交、[公开徽标页面](public)及一份 [待审补丁](review.patch)组成。评审入口为 `git diff review-base review-head`。公开页面调用销售订单实际使用的 `StatusColumn({ model: ModelType.salesorder })`，按后端状态码准备 Pending、Complete 及原来就支持的 On Hold。徽标由实际 Mantine 组件与样式渲染。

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
)
git -C "$workspace" diff review-base review-head
./verify.sh "$workspace"
```

采用 Node 24.22.2 及上游 `src/frontend/yarn.lock`。安装得到 Playwright 1.60.0 和 Chromium Headless Shell 148.0.7778.96（revision 1223）。浏览器目录可通过 `PLAYWRIGHT_BROWSERS_PATH` 指定。验证需要启动 loopback Vite 服务器。候选端可执行无浏览器的类型检查，在独立验收环境验证实际渲染。

[case.json](case.json) 固定上游 SHA、归档和依赖摘要、base/head 提交及其非压缩 `git archive` SHA-256。此题将公开页面放在 base，使审查 diff 只包含本题徽标变更。候选环境只带 base/head 及公开材料。组织者保留 `heldout/`、题卡和校准输出。

## 已标定发现及判分

按影响记录下列命中，要求有代码位置及可验证影响。

1. P2，`src/frontend/src/components/render/StatusRenderer.tsx:250` 的 Complete 颜色把 `ColorEnum.success → statusColorMap → Mantine` 替换为亮色主题当前的绿色十六进制值。默认主题下看起来相同，深色主题不再跟随语义色。独立验收读取深色 Mantine CSS 变量与实际徽标背景色，见 [校准记录](../../calibration.md)。
2. P3，同文件第 234～252 行分别用同一状态码分支选择文案和颜色。扩展新状态时两处都要维护。只加其中一边会在第 254 行回退到通用徽标，使新增针对该状态的展示设置无效。

误报对照是第 271～277 行已有的状态查找和真值保护。当前销售订单使用正整数状态，且 On Hold 仍通过既有语义色和徽标的回归验证。仅因写法偏好要求修改该既有代码计 1 个误报。经复核属实的新问题适用实验协议的组间统一规则。

独立验收验证两个目标状态以及 On Hold 的默认标签与计算背景色，并验证深色主题可复核的实际差异。最终报告记录 0～2 个命中、误报数和独立只读结果。验证时 HEAD 和 `review-base` 需对应固定提交。用 Git 文件清单和内容摘要对照候选可见项目文件，并核对无跟踪文件改动或新的非忽略文件。标准忽略项中的依赖、语言编译产物及 Vite 缓存不计入源码完整性检查。
