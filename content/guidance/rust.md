# Rust

## 适用范围与版本

本专项补充通用接口、资源错误边界与验证要求。来源于 2026-11-30 核对的 Rust Book、Reference、API Guidelines 和标准库文档（当日 stable 文档为 1.100.1），不要求项目升级到该版本。先核对 `rust-toolchain.toml`／`rust-toolchain`、`Cargo.toml` 的 `rust-version`、`edition`、workspace、features、目标平台及 CI 工具链。本文借用与错误机制适用于当前稳定 Rust；具体 API、edition 差异与 MSRV 需按目标工具链确认。

### RS01

**默认值：沿用项目格式。** 读 `rustfmt.toml`／`.rustfmt.toml` 的生效层级、工具链与 `edition`／`style_edition` 支持；无配置时使用该工具链官方默认风格。依据为 [Rust Style Guide](https://doc.rust-lang.org/style-guide/)，限制改动范围是 Praxis 建议。工作区缩进不同于默认时保留工作区配置，不连带格式化无关 crate；用项目现有 formatter 检查实际目标文件，生成文件或明确忽略项按项目规则处理，不能拿另一版本 rustfmt 的结果当作当前契约。

## 模块与接口

### RS05

**默认值：模块表达职责和公开边界。** 沿用 crate 组织方式；拥有预测能力的模块可命名 `forecast.rs`，实现归职责所有者，入口按需要声明子模块、组织启动与再导出稳定 API。业务代码优先显式导入，项目已有 prelude、受控再导出或局部测试 `use super::*` 可按惯例保留。检查 `mod`、`use`、`pub`／`pub(crate)`、直接调用方与初始化入口，避免把文件名规则当成机械一类型一文件。本条为 Praxis 组织默认值，语言的可见性仍须由目标编译器检查；文件名受既有接口和构建生成约束时优先兼容。

### RS03

**条件性：所有权选择表达真实生命周期。** 只读使用可借用；需要保存到超出当前借用期、后台任务或真正接管资源时持有所有权；克隆是独立副本或共享句柄的明确需要，不能只为躲避借用设计问题引入 `clone` 或共享可变状态。依据为 [Rust 借用与引用](https://doc.rust-lang.org/book/ch04-02-references-and-borrowing.html)的有效引用与可变借用约束；选择哪种接口是 Praxis 的工程判断。检查函数签名、返回引用所依赖的输入、调用后的用途、`Clone` 成本、`Rc`／`Arc` 是否只共享还是还需同步，不能把通过编译等同于业务所有权合理。

### RS06

**条件性：只读内容借用用切片。** 只读文本优先 `&str`，只读连续元素优先 `&[T]`，让已有 `String`／`Vec<T>` 和切片直接调用，依据为 [Rust Book 切片](https://doc.rust-lang.org/book/ch04-03-slices.html)的参数示例及 [API Guidelines C-CALLER-CONTROL](https://rust-lang.github.io/api-guidelines/flexibility.html)的所有权建议。采用切片是符合这些机制的 Praxis 接口建议，不是语法限制。需要取得所有权、增长容量、修改容器结构或依赖具体容器能力时选 `String`／`Vec<T>` 或适当可变借用，并说明原因。

走读 `fn title_len(title: &str) -> usize`：调用方持有 `String` 时传 `&title`，之后仍可使用原值；不要为适配 `String` 入参先 `clone`。若函数必须把标题存入长期拥有的记录，持有 `String` 或在明确边界复制才表达真实需求。核对全部受影响调用处、返回借用与输入生命周期关系，以及新增分配，使用项目工具链编译相关目标；库泛型入口仅在真实复用需要时采用。

### RS07

**条件性：调用处可读的模式契约。** `set_visible(true)` 含义明确可保留；`render_map(true)` 需要翻定义才知业务模式时可用 `Layer::Recommendation`，依据为 [Rust API Guidelines 类型安全建议](https://rust-lang.github.io/api-guidelines/type-safety.html)。Praxis 不禁止所有布尔参数。检查每个调用方及模式对应的前置条件／结果，互斥模式可枚举。应用内部接口满足当前调用方即可；公共库确有多类消费者时再按 [API 灵活性指南](https://rust-lang.github.io/api-guidelines/flexibility.html)考虑泛型或更通用返回值，核对 MSRV、公开签名和兼容成本，不为假想复用扩展接口。

## 错误、安全与验证

### RS02

**正确性：区分缺失与可恢复失败。** 调用方只关心有无的预期缺失用 `Option`，如内存表查询；需要区分失败原因用 `Result`，如配置的 I/O 与解析错误。依据为标准库 [Option](https://doc.rust-lang.org/std/option/) 与 [Result](https://doc.rust-lang.org/std/result/)。具体错误分类由项目接口契约决定；正常失败由调用方处理或传播，不能用 `ok()` 等转换悄悄丢掉所需原因。检查返回签名、`?`、错误映射以及所有直接消费者的分支，第三方固定 API 可以在明确边界适配。

### 终止与前置条件

**正确性。** `panic!`、`unwrap`／`expect` 需要可指出的前置条件证明，或明确遇到该情况应终止的接口契约；正常外部输入失败不因省事转成 panic。[Rust Book panic 判断](https://doc.rust-lang.org/book/ch09-03-to-panic-or-not-to-panic.html)区分可恢复失败和不变量破坏。检查断言条件由哪条实际路径建立、在并发或重构后是否仍成立，以及调用方是否能处理失败；测试、示例和已证明常量等可合理使用，但注释不能替代事实。项目 `panic` 策略影响退出行为，应核对 Cargo profile 与运行边界。

### RS04

**正确性：安全不变量由可追踪代码维护。** 每个 `unsafe` 块／函数明确指针有效性、初始化、对齐、别名、生命周期或 FFI 契约中实际相关的不变量，以及谁建立、谁保持；缩小作用范围，让安全接口不能由安全调用者触发未定义行为。依据为 [Rust Reference 未定义行为](https://doc.rust-lang.org/reference/behavior-considered-undefined.html)，`unsafe` 不豁免这些语义。检查调用方、封装边界、`SAFETY` 说明与项目已有 lint／Miri／目标测试；没有运行相应工具就记录未验证。外部 FFI 不变量需引用对应库版本文档，不能仅用“性能需要”解释安全性；可用现成安全接口时优先复用是 Praxis 建议。

## 按改动检查

**正确性：从调用方复核契约。** 参数变化核对业务模式可读、只读调用能用已有借用值、所有权转移有实际后续用途；新增克隆或分配逐处说明。错误变化核对缺失、可恢复错误、不变量破坏的不同路径，确认 `unsafe`／`unwrap` 前置条件在实际路径成立。依据为本页条款与 Praxis 证据要求，按受影响 crate、features、目标平台选择现有构建、测试与检查，记录命令、真实诊断和未验证范围；不把默认 features 构建成功当作所有目标通过。
