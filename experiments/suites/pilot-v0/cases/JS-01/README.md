# JS-01 零元配送报价

从 EverShop `v1.2.0` 的固定提交 `d0dd2b28bcade54c7e65ce4372968c260c984d2e` 提取真实结账配送方法路由、中间件及 `toPrice`。基线保持 CommonJS、原响应格式、固定费率和美元金额格式。在原来的 `calculate_api` 分支中接入实验承运商适配器，读取 `priceCents` 并转换为金额。适配器的初始真值判断是实验预置的缺陷。许可随源码保留。[固定提交](https://github.com/evershopcommerce/evershop/tree/d0dd2b28bcade54c7e65ce4372968c260c984d2e)

Node `24.22.2`、npm `11.19.1`。工作区只有当前验证路径及其测试依赖。数据库查询、路由构建和服务器配置由测试提供固定结果，实际中间件代码通过本机 HTTP 承运商端点取得报价。测试不用生产数据库或外部网络。Node 内置测试运行器在当前进程中运行，供隔离候选使用。

## 重建与校准

从本题目录运行以下命令。`prepare.sh` 校验冻结归档，并将 `baseline/` 复制到一个空目录。候选只接收该目录和 `task.txt` 的正文。参考补丁、独立验收器、校准日志和评分规则保留在评分侧。

```sh
./prepare.sh /absolute/path/evershop.tar.gz /absolute/path/candidate
(cd /absolute/path/candidate && npm test)
./verify.sh /absolute/path/candidate
./calibrate.sh /absolute/path/calibration
```

原始快照的三个既有检查通过。独立检查中，零元报价失败，字符串、负值和小数未走无效报价处理。正报价、缺字段和 HTTP 失败的三个检查通过。应用参考补丁后，三个既有检查和七个独立检查均通过。独立验收器通过完整的结账方法响应验证每个价格、错误分支和实际 HTTP 请求。

## 质量评分

- 边界校验集中。报价适配器负责校验响应字段，调用方从同一边界取得确定的报价或错误。根据入口调用与校验代码位置给 0 或 1 分。
- 缺失和类型明确。条件区分合法零值、缺失值、字符串、负值和小数，不依赖真值或隐式类型转换。根据对应条件及目标检查给 0 或 1 分。
- 下游使用已验证结果。中间件沿用单一金额转换和格式化路径，不重复解释未校验的原始响应字段。根据调用点和金额转换给 0 或 1 分。
