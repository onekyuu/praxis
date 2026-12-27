# 项目约定

在现有 Cargo 工作区内交付。`dispatch` 是供其他应用直接使用的库，`cli` 提供名为 `manifest` 的可执行文件。保持现有包名与依赖方向。只用标准库和已有路径依赖，离线构建。基准工具链为 Rust 和 Cargo 1.93.1，edition 2024，使用随附 rustfmt 默认格式，无可选特性。面向本机普通文件和显式传入的路径，无网络、后台服务或原生扩展。

手持机已在使用 `dispatch::inspection::requires_check`，须保留其调用方式。交接清单和手持机执行同一套分流政策。目标目录由本次操作独占，不考虑第三方同时改名、进程被强制结束或断电，检查范围包括普通写入错误。

交付范围包括工作区及两个包的 Cargo 清单、锁文件、所有 Rust 源码和测试。保留 `samples/` 的输入供手工核对，排除 `target/`、临时输出和编辑器文件。在工作区根目录可执行以下命令。

```sh
cargo fmt --all --check
cargo test --workspace --locked --offline
cargo run --locked --offline -p manifest -- preview samples/station.cfg samples/scans.txt
```
