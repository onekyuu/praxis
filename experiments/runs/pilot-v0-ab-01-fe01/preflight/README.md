# FE-01 启动前检查

- 用冻结的 Kepler.gl `953d13036115c37cf0b1c46ec35dbe7beeb1c530` 上游归档重建起点。15 个文件的快照摘要为 `c011a76aa2a9be748be25dd59aca4299df94aab6cb4f5dd24e2ddb1579feb655`，锁文件摘要为 `6ab800848925d01b93339e1549e9441de7375c1bec824468fe1613371d9ad0cb`。B 组的 `praxis-0.1.0.tgz` 摘要为 `2ffecf059760bc070ff74c9d9b7f5a22adc813b24216bd7e00029e747f87f0aa`。
- 用 `codex debug prompt-input` 检查同一次运行所用配置中的 Praxis 技能清单。[A 组](A-skills.json)为空，[B 组](B-skills.json)登记了 `debug`、`develop`、`review`。
- A、B 都能写自己的项目副本、绑定并连接回环服务。两组均无法读取评分规范、独立项目副本、当前启动配置和其他临时目录，也无法写入依赖。只有 B 能读取 Praxis 安装的技能文件。[A 组探针](A-boundaries.json) · [B 组探针](B-boundaries.json)
- 两组沙箱中的 `npm run typecheck && npm test` 均通过。[A 组](A-existing.stdout) · [B 组](B-existing.stdout)
- 同一独立浏览器断言在起点失败，风险层仍显示运力图例。应用已冻结的参考补丁后，浏览器确认初始运力图例及两轮往返切换均通过。[起点断言](calibration-red.stderr) · [参考补丁通过](calibration-green.stdout)
