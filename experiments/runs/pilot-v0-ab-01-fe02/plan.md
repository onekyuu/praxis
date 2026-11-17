# FE-02 三轮 A/B 对照

本次运行使用 `pilot-v0-ab-01` 中 FE-02 的六次会话，保留原始配对和相对顺序。题库摘要为 `1a1b8153554787505bfa108336847eb96b7883471d5887e580b686022eda77a2`，FE-02 起点摘要为 `57bedf3a8159add8d6caee009cb5d540000d8d146bdd7ece8110dc7aa0472475`。[冻结批次计划](../../plans/pilot-v0-ab-01/plan.md) · [原始顺序](../../plans/pilot-v0-ab-01/order.csv) · [验收和评分](../../suites/pilot-v0/cases/FE-02/README.md)

| 原序号 | 配对 | 轮次 | 分组 | 尝试  |
| -----: | ---- | ---: | ---- | ----- |
|      1 | p01  |    3 | B    | p01-1 |
|      2 | p01  |    3 | A    | p01-2 |
|      7 | p04  |    2 | A    | p04-1 |
|      8 | p04  |    2 | B    | p04-2 |
|     21 | p11  |    1 | B    | p11-1 |
|     22 | p11  |    1 | A    | p11-2 |

两组使用同一条普通请求。A 无 Praxis，B 使用 6.2 原版 `praxis-0.1.0.tgz`，包摘要为 `2ffecf059760bc070ff74c9d9b7f5a22adc813b24216bd7e00029e747f87f0aa`。macOS arm64、Codex CLI `0.169.0-alpha.11.1`、`gpt-6.1-sol`、推理强度 `high`。候选时限 600 秒，每项验收时限 300 秒。

每次会话从重建起点克隆独立目录，复用同一份锁定的前端依赖。Node `24.22.2`，Yarn `1.22.22`，Playwright `1.60.0`，Chromium Headless Shell `148.0.7778.96`。候选可运行 Lingui 和 TypeScript 检查，前端依赖设置为只读。浏览器通过独立验收环境运行，测试替换本地销售订单 API 响应。隔离和校准记录在 `preflight/` 下。
