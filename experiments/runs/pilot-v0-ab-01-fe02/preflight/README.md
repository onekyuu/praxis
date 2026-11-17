# FE-02 启动前检查

- 从冻结的 InvenTree `8df20e39abe6170c5824c38118f1d7b1d8fabe4a` 归档重建题目。完整起点摘要和 `src/frontend/yarn.lock` 摘要均与题库一致。B 组安装的三个 Skill 和 15 份规范文件与 6.2 原始包比对一致。
- 同配置启动前，A 组无 Praxis 条目，B 组登记 `debug`、`develop`、`review`。两组都能写自己的项目、访问回环，前端依赖只读，独立验收、旧结果和会话配置无法读取。[A 技能登记](A-skills.json) · [B 技能登记](B-skills.json) · [A 隔离结果](A-boundaries.json) · [B 隔离结果](B-boundaries.json)
- 两组沙箱的 Lingui 编译和 TypeScript 检查均通过。公开浏览器回归在独立环境通过，覆盖默认列表、清除筛选和显式选择状态。[A 既有检查](A-existing.json) · [B 既有检查](B-existing.json) · [A 公开回归](A-public-smoke.stdout) · [B 公开回归](B-public-smoke.stdout)
- 冻结起点能正确选择 Pending 及清除筛选，后台刷新后仍显示两条订单，总数为 2。对照补丁复用原有筛选查询后，刷新时保持一条订单和总数 1，清除筛选后仍显示两条。[起点浏览器输出](A-calibration-red.stdout) · [起点失败断言](A-calibration-red.stderr) · [参考补丁通过结果](A-calibration-green.stdout)
