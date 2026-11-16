# FE-01 地图图例切换

该起点基于 Kepler.gl `v3.3.0-alpha.18` 的 TypeScript `examples/get-started` 和同版本发布组件。实际 Kepler reducer 接收本地数据并切换图层，应用复用 Kepler 的 `LegendRow`，底图为内嵌数据。风险图层初始复用运力图例。[固定提交](https://github.com/keplergl/kepler.gl/tree/953d13036115c37cf0b1c46ec35dbe7beeb1c530)

使用 Node `22.12.0` 和 npm `10.9.0`。`prepare.sh` 校验上游归档与 `baseline.sha256`，把候选快照放到新目录。候选可执行 `npm run typecheck` 和 `npm test`，独立验收还需要与 `playwright-core` `1.64.0` 对应的 Chromium Headless Shell `156.0.8078.4`。浏览器校验真实可见的标签与色块。

```sh
./prepare.sh "$archive" "$workspace"
(cd "$workspace" && npm ci --no-audit --no-fund)
(cd "$workspace" && node node_modules/playwright-core/cli.js install chromium --only-shell)
./verify.sh "$workspace"
```

在参考副本应用 `judge/reference.patch` 重跑独立检查。起点和参考交付的预期见[校准记录](../../calibration.md)。评分方使用 `judge/` 中的[判分细则和类型探针](judge/rubric.md)。
