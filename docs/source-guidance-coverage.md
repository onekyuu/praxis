# 源码指导覆盖清单

下表按主题列出 117 个条款的编号范围。后文逐项记录每个编号涉及的工程决定，以及在[随包源码指导](../content/guidance/README.md)中的交付位置。同一编号可以包含多个决定。

| 主题                   | 编号范围    |
| ---------------------- | ----------- |
| 代码书写               | W01–W09     |
| 函数与接口             | F01–F09     |
| 文件                   | L01–L09     |
| 模块                   | M01–M08     |
| 类型与数据             | D01–D07     |
| 错误与资源             | E01–E08     |
| 前端                   | B01–B07     |
| CSS                    | CSS01–CSS06 |
| React                  | C01–C12     |
| TypeScript／JavaScript | TS01–TS05   |
| Python                 | PY01–PY06   |
| Rust                   | RS01–RS07   |
| 测试、改动范围与审查   | V01–V08     |
| 测试驱动开发           | TD01–TD16   |

写前与审查入口核对源码、调用关系和交付证据。TDD 运行顺序、功能验收和流程日志由项目工作流负责。本清单按工程决定标明条款归属。新增条款时更新编号范围、工程决定和正文链接。适用例外见[项目约定](../content/guidance/implementation.md#判断项目约定的优先级)，证据要求见[源码审查指导](../content/guidance/verification.md)。

## 书写、接口与模块

| 原始来源         | 工程决定                                                                 | 任务 | 交付位置                                                       |
| ---------------- | ------------------------------------------------------------------------ | ---- | -------------------------------------------------------------- |
| `W01`            | 名称表达领域含义和单位                                                   | 7.2  | [正文](../content/guidance/writing.md#w01)                     |
| `W01`            | 同一概念统一命名，缩写沿用稳定词汇                                       | 7.2  | [正文](../content/guidance/writing.md#w01)                     |
| `W02`            | 布尔名称表达状态或能力，减少双重否定                                     | 7.2  | [正文](../content/guidance/writing.md#w02)                     |
| `W03`            | 按目标路径生效的 formatter 格式书写                                      | 7.2  | [正文](../content/guidance/writing.md#w03)                     |
| `W03`            | 无配置时采用稳定写法或语言通行格式，不引入新工具                         | 7.2  | [正文](../content/guidance/writing.md#w03)                     |
| `W04`            | 用守卫压平无效路径                                                       | 7.2  | [正文](../content/guidance/writing.md#w04)                     |
| `W04`            | 资源或事务依赖统一出口时保留生命周期结构                                 | 7.2  | [正文](../content/guidance/writing.md#w04)                     |
| `W05`            | 复杂条件用领域名称表达，简单条件保留原位                                 | 7.2  | [正文](../content/guidance/writing.md#w05)                     |
| `W06`            | 业务含义、单位和共享约束使用具名常量                                     | 7.2  | [正文](../content/guidance/writing.md#w06)                     |
| `W06`            | 清楚的局部字面量与普通计数保留原位                                       | 7.2  | [正文](../content/guidance/writing.md#w06)                     |
| `W07`            | 妨碍理解的多层三元、链式副作用改为显式控制流                             | 7.2  | [正文](../content/guidance/writing.md#w07)                     |
| `W08`            | 注释解释原因、外部限制与不变量                                           | 7.2  | [正文](../content/guidance/writing.md#w08)                     |
| `W08`            | 公共接口记录契约，修改实现同步相关注释                                   | 7.2  | [正文](../content/guidance/writing.md#w08)                     |
| `W09`            | 保留许可证、生成标记及必要工具指令                                       | 7.2  | [正文](../content/guidance/writing.md#w09)                     |
| `W09`            | 类型或 lint 抑制限定范围并给出依据，不隐藏未解决错误                     | 7.2  | [正文](../content/guidance/writing.md#w09)                     |
| `F01`            | 函数承担可命名职责，独立变化的业务决策适时拆分                           | 7.2  | [正文](../content/guidance/design.md#f01)                      |
| `F02`            | 稳定概念、语义相同的复用或副作用隔离成立时提取函数                       | 7.2  | [正文](../content/guidance/design.md#f02)                      |
| `F03`            | 无职责收益的参数转发或清楚的一行表达式保留原位                           | 7.2  | [正文](../content/guidance/design.md#f03)                      |
| `F04`            | 共享不变量和资源生命周期的相邻步骤保持关系可见                           | 7.2  | [正文](../content/guidance/design.md#f04)                      |
| `F05`            | 参数只表达调用方真正需提供的信息                                         | 7.2  | [正文](../content/guidance/design.md#f05)                      |
| `F05`            | 易混淆的位置参数按语言和接口惯例改用具名形式                             | 7.2  | [正文](../content/guidance/design.md#f05)                      |
| `F06`            | 不同前提或结果的模式用独立入口或明确变体表达                             | 7.2  | [正文](../content/guidance/design.md#f06)                      |
| `F06`            | 契约清楚的简单布尔参数可以保留                                           | 7.2  | [正文](../content/guidance/design.md#f06)                      |
| `F07`            | 独立业务计算通过输入返回值表达                                           | 7.2  | [正文](../content/guidance/design.md#f07)                      |
| `F07`            | I/O 和状态修改集中在可见边界                                             | 7.2  | [正文](../content/guidance/design.md#f07)                      |
| `F08`            | 返回值和失败方式匹配调用契约                                             | 7.2  | [正文](../content/guidance/design.md#f08)                      |
| `F08`            | 异步完成时点匹配副作用承诺                                               | 7.2  | [正文](../content/guidance/design.md#f08)                      |
| `F08`            | 改变接口同步受影响调用方                                                 | 7.2  | [正文](../content/guidance/design.md#f08)                      |
| `F09`            | 按职责与理解成本判断长函数，不设统一行数上限                             | 7.2  | [正文](../content/guidance/design.md#f09)                      |
| `L01`            | 无关职责、不同依赖或独立变化原因成立时拆文件                             | 7.2  | [正文](../content/guidance/modules.md#l01)                     |
| `L02`            | 紧密关联主体的局部辅助函数和类型可同文件放置                             | 7.2  | [正文](../content/guidance/modules.md#l02)                     |
| `L03`            | 类型跟随语义所有者，稳定共享契约才单独提取                               | 7.2  | [正文](../content/guidance/modules.md#l03)                     |
| `L04`            | TS／JS 普通文件默认 kebab-case，主要组件文件默认 PascalCase              | 7.2  | [正文](../content/guidance/modules.md#l04)                     |
| `L04`            | 框架文件名和项目惯例覆盖默认命名                                         | 7.2  | [正文](../content/guidance/modules.md#l04)                     |
| `L05`            | 普通 TS／JS 模块默认命名导出，尊重框架和已有默认导出契约                 | 7.2  | [正文](../content/guidance/modules.md#l05)                     |
| `L06`            | 只导出调用方需要的能力，内部实现保持私有                                 | 7.2  | [正文](../content/guidance/modules.md#l06)                     |
| `L06`            | 使用次数不能单独决定是否导出或拆分                                       | 7.2  | [正文](../content/guidance/modules.md#l06)                     |
| `L07`            | 公共接口靠前，相关类型与辅助实现就近组织                                 | 7.2  | [正文](../content/guidance/modules.md#l07)                     |
| `L07`            | 初始化顺序与执行语义优先于声明排列风格                                   | 7.2  | [正文](../content/guidance/modules.md#l07)                     |
| `L08`            | 目录入口只聚合稳定公开能力，核对 barrel 的循环与所有权影响               | 7.2  | [正文](../content/guidance/modules.md#l08)                     |
| `L09`            | 文件长度触发职责检查，以理解与维护收益决定拆分                           | 7.2  | [正文](../content/guidance/modules.md#l09)                     |
| `M01`            | 沿用稳定目录，新模块按业务能力与所有权归组                               | 7.2  | [正文](../content/guidance/modules.md#m01)                     |
| `M02`            | 共同变化的实现、类型、样式与测试靠近，尊重发布构建约束                   | 7.2  | [正文](../content/guidance/modules.md#m02)                     |
| `M03`            | 在真实边界转换 UI、终端和传输表示，不给每个调用加层                      | 7.2  | [正文](../content/guidance/modules.md#m03)                     |
| `M04`            | 遵守项目依赖方向与公共接口                                               | 7.2  | [正文](../content/guidance/modules.md#m04)                     |
| `M04`            | 新增依赖核对运行时初始化循环及实际后果                                   | 7.2  | [正文](../content/guidance/modules.md#m04)                     |
| `M05`            | 同一状态和规则由明确所有者维护，消费者通过接口读取或更新                 | 7.2  | [正文](../content/guidance/modules.md#m05)                     |
| `M05`            | 缓存、同步副本与历史快照明确一致性和时点契约                             | 7.2  | [正文](../content/guidance/modules.md#m05)                     |
| `M06`            | 已有共同语义才提取共享模块，外观相似且含义独立的实现可保留               | 7.2  | [正文](../content/guidance/modules.md#m06)                     |
| `M07`            | 工具函数按能力归属，进入通用目录前先找明确所有者                         | 7.2  | [正文](../content/guidance/modules.md#m07)                     |
| `M08`            | 同一操作维持清晰路径，改接口同步迁移调用方                               | 7.2  | [正文](../content/guidance/modules.md#m08)                     |
| `M08`            | 兼容层只承担真实兼容需求并明确退出条件                                   | 7.2  | [正文](../content/guidance/modules.md#m08)                     |
| `writing.md:L5`  | 沿用目标目录实际生效的 lint 与命名约定                                   | 7.2  | [正文](../content/guidance/writing.md#默认值)                  |
| `writing.md:L5`  | 名称表达领域概念和单位                                                   | 7.2  | [正文](../content/guidance/writing.md#w01)                     |
| `writing.md:L5`  | 同一概念同名，缩写采用项目可识别词汇                                     | 7.2  | [正文](../content/guidance/writing.md#w01)                     |
| `writing.md:L5`  | 优先直接可读的控制流                                                     | 7.2  | [正文](../content/guidance/writing.md#w07)                     |
| `writing.md:L9`  | 从目标路径确认所属包与 formatter 配置、覆盖和忽略范围                    | 7.2  | [正文](../content/guidance/writing.md#w03)                     |
| `writing.md:L9`  | 采用实际生效设置，无配置时用稳定或通行格式                               | 7.2  | [正文](../content/guidance/writing.md#w03)                     |
| `writing.md:L9`  | 格式修改限于授权范围                                                     | 7.2  | [正文](../content/guidance/writing.md#w03)                     |
| `writing.md:L11` | 生成文件按项目生成流程处理                                               | 7.2  | [正文](../content/guidance/writing.md#w03)                     |
| `writing.md:L11` | 排除的手写文件按目录约定和同类文件核对                                   | 7.2  | [正文](../content/guidance/writing.md#w03)                     |
| `writing.md:L11` | 被忽略文件不能凭成功退出声称检查通过                                     | 7.2  | [正文](../content/guidance/writing.md#w03)                     |
| `writing.md:L11` | 使用所属包只读格式检查核对目标版本                                       | 7.2  | [正文](../content/guidance/writing.md#w03)                     |
| `writing.md:L15` | 布尔名称表达状态或能力并减少双重否定                                     | 7.2  | [正文](../content/guidance/writing.md#w02)                     |
| `writing.md:L15` | 用守卫和提前返回压平无效路径                                             | 7.2  | [正文](../content/guidance/writing.md#w04)                     |
| `writing.md:L15` | 资源或事务需要统一出口时保留结构                                         | 7.2  | [正文](../content/guidance/writing.md#w04)                     |
| `writing.md:L16` | 需要追踪多个字段的条件用领域名称表达                                     | 7.2  | [正文](../content/guidance/writing.md#w05)                     |
| `writing.md:L16` | 含义直接的局部条件保留原位                                               | 7.2  | [正文](../content/guidance/writing.md#w05)                     |
| `writing.md:L16` | 多个相似判断先比较共同业务语义再决定共享                                 | 7.2  | [正文](../content/guidance/design.md#提取与保留)               |
| `writing.md:L16` | 嵌套条件混有状态修改、日志或 I/O 时显式展示执行顺序                      | 7.2  | [正文](../content/guidance/writing.md#w07)                     |
| `writing.md:L17` | 用常量表达业务含义、单位和共享约束                                       | 7.2  | [正文](../content/guidance/writing.md#w06)                     |
| `writing.md:L17` | 清楚的局部字面量与普通计数无需全部命名                                   | 7.2  | [正文](../content/guidance/writing.md#w06)                     |
| `writing.md:L18` | 注释解释原因、限制和不明显的不变量                                       | 7.2  | [正文](../content/guidance/writing.md#w08)                     |
| `writing.md:L18` | 公共接口按项目要求记录契约                                               | 7.2  | [正文](../content/guidance/writing.md#w08)                     |
| `writing.md:L18` | 实现修改同步相关注释                                                     | 7.2  | [正文](../content/guidance/writing.md#w08)                     |
| `writing.md:L22` | 保留许可证、生成标记与必要工具指令                                       | 7.2  | [正文](../content/guidance/writing.md#w09)                     |
| `writing.md:L22` | 抑制用于有依据的局部互操作或限制，说明范围与原因                         | 7.2  | [正文](../content/guidance/writing.md#w09)                     |
| `writing.md:L22` | 抑制不能隐藏未解决错误                                                   | 7.2  | [正文](../content/guidance/writing.md#w09)                     |
| `writing.md:L26` | 对照调用、契约和相邻实现核对同概念名称与单位                             | 7.2  | [正文](../content/guidance/writing.md#w01)                     |
| `writing.md:L26` | 核对提取常量是否表达业务含义                                             | 7.2  | [正文](../content/guidance/writing.md#w06)                     |
| `writing.md:L26` | 采用项目已有 formatter 和 lint 核对可自动检查写法                        | 7.2  | [正文](../content/guidance/writing.md#按改动检查)              |
| `writing.md:L27` | 走读正常与提前返回路径，核对副作用顺序及必要清理                         | 7.2  | [正文](../content/guidance/writing.md#w04)                     |
| `writing.md:L27` | 核对相关注释与当前实现一致                                               | 7.2  | [正文](../content/guidance/writing.md#w08)                     |
| `writing.md:L27` | 核对抑制范围与当前诊断及实现一致                                         | 7.2  | [正文](../content/guidance/writing.md#w09)                     |
| `design.md:L5`   | 先确认调用方需要的输入和可见状态变化                                     | 7.2  | [正文](../content/guidance/design.md#契约先于拆分)             |
| `design.md:L5`   | 区分已有记录维护权限与目标接受新操作资格                                 | 7.2  | [正文](../content/guidance/design.md#已有记录权限与新关联资格) |
| `design.md:L5`   | 最终写入入口分别校验保留原关联与建立或更换关联条件                       | 7.2  | [正文](../content/guidance/design.md#已有记录权限与新关联资格) |
| `design.md:L5`   | 局部更新从原记录保留契约要求不变的值                                     | 7.2  | [正文](../content/guidance/design.md#局部更新与有损表示)       |
| `design.md:L5`   | 显示或传输格式有损时只转换本次修改字段                                   | 7.2  | [正文](../content/guidance/design.md#局部更新与有损表示)       |
| `design.md:L5`   | 改变接口同步受影响调用方                                                 | 7.2  | [正文](../content/guidance/design.md#f08)                      |
| `design.md:L7`   | 函数承载可命名职责，无关业务决策或独立变化原因混杂时拆分                 | 7.2  | [正文](../content/guidance/design.md#f01)                      |
| `design.md:L7`   | 参数表达调用方真正需要的信息                                             | 7.2  | [正文](../content/guidance/design.md#f05)                      |
| `design.md:L7`   | 可互换且含义不清的位置参数改为带单位的命名对象                           | 7.2  | [正文](../content/guidance/design.md#f05)                      |
| `design.md:L7`   | 多种模式的前提或结果不同时用独立入口或明确变体                           | 7.2  | [正文](../content/guidance/design.md#f06)                      |
| `design.md:L7`   | 含义简单的布尔参数可保留                                                 | 7.2  | [正文](../content/guidance/design.md#f06)                      |
| `design.md:L11`  | 并读目标版本接口声明、实现与直接消费结果的调用方                         | 7.2  | [正文](../content/guidance/design.md#f08)                      |
| `design.md:L11`  | 区分成功、失败值、抛出与异步拒绝                                         | 7.2  | [正文](../content/guidance/design.md#f08)                      |
| `design.md:L11`  | 确认等待完成时哪些副作用已生效                                           | 7.2  | [正文](../content/guidance/design.md#f08)                      |
| `design.md:L11`  | 失败方式或完成时点改变时更新调用方和对应测试                             | 7.2  | [正文](../content/guidance/design.md#f08)                      |
| `design.md:L13`  | 返回失败改为拒绝 Promise 时核对漏捕获和错误成功提示                      | 7.2  | [正文](../content/guidance/design.md#f08)                      |
| `design.md:L13`  | 适配层可转换边界两侧错误表示，核对转换及消费路径                         | 7.2  | [正文](../content/guidance/design.md#f08)                      |
| `design.md:L13`  | 只改变内部实现时核对外部契约与原调用仍一致                               | 7.2  | [正文](../content/guidance/design.md#f08)                      |
| `design.md:L17`  | 按项目领域用语命名判断，让调用方读出资格含义                             | 7.2  | [正文](../content/guidance/design.md#提取与保留)               |
| `design.md:L17`  | 多个调用方按同一契约作同一决定时复用规则所有者                           | 7.2  | [正文](../content/guidance/design.md#提取与保留)               |
| `design.md:L17`  | 写法相似而业务含义不同的判断独立保留                                     | 7.2  | [正文](../content/guidance/design.md#提取与保留)               |
| `design.md:L17`  | 独立计算通过输入返回值表达，I/O 与状态修改保持可见                       | 7.2  | [正文](../content/guidance/design.md#f07)                      |
| `design.md:L17`  | 共享不变量、事务和资源生命周期的步骤保持关系可见                         | 7.2  | [正文](../content/guidance/design.md#f04)                      |
| `design.md:L19`  | 导入流程可提取纯解析和领域校验，写入事务归调用层                         | 7.2  | [正文](../content/guidance/design.md#f07)                      |
| `design.md:L19`  | 清楚的 filter 表达式保留原位，不增加仅转发参数的包装                     | 7.2  | [正文](../content/guidance/design.md#f03)                      |
| `design.md:L21`  | 长度、嵌套和参数数量只是检查信号，拆分说明实际维护收益                   | 7.2  | [正文](../content/guidance/design.md#f09)                      |
| `design.md:L21`  | React 组件与 Hook 的职责判断补选相应专项                                 | 7.2  | [正文](../content/guidance/design.md#f09)                      |
| `design.md:L25`  | 从受影响调用方核对每个输入用途及返回、错误和完成条件                     | 7.2  | [正文](../content/guidance/design.md#按改动检查)               |
| `design.md:L26`  | 拆分后调用方无需了解内部步骤                                             | 7.2  | [正文](../content/guidance/design.md#f01)                      |
| `design.md:L26`  | 沿调用链核对事务开始、提交与资源释放仍有同一责任边界                     | 7.2  | [正文](../content/guidance/design.md#f04)                      |
| `modules.md:L5`  | 修改规则前定位所有者、调用方及状态和副作用依赖                           | 7.2  | [正文](../content/guidance/modules.md#修改前的文件职责检查)    |
| `modules.md:L5`  | 拆分限于简化本次授权改动并验证原行为                                     | 7.2  | [正文](../content/guidance/modules.md#修改前的文件职责检查)    |
| `modules.md:L5`  | 长文件沿调用检查独立变化职责，而非按行数机械拆分                         | 7.2  | [正文](../content/guidance/modules.md#l09)                     |
| `modules.md:L5`  | 共同变化或共享事务的逻辑适合放在一起                                     | 7.2  | [正文](../content/guidance/modules.md#l01)                     |
| `modules.md:L7`  | 安装预览与执行共用版本和完整性维护判定规则                               | 7.2  | [正文](../content/guidance/design.md#提取与保留)               |
| `modules.md:L7`  | 预览与执行分别读取当时状态再调用规则                                     | 7.2  | [正文](../content/guidance/design.md#提取与保留)               |
| `modules.md:L7`  | 文件替换与回滚保留同一发布责任边界                                       | 7.2  | [正文](../content/guidance/design.md#提取与保留)               |
| `modules.md:L9`  | 结合项目约定和同类文件判断长度，遵守明确长度限制                         | 7.2  | [正文](../content/guidance/modules.md#l09)                     |
| `modules.md:L13` | 无关职责、不同依赖或独立变化原因成立时拆文件                             | 7.2  | [正文](../content/guidance/modules.md#l01)                     |
| `modules.md:L13` | 紧密关联主体的辅助函数与类型可同文件放置                                 | 7.2  | [正文](../content/guidance/modules.md#l02)                     |
| `modules.md:L13` | 类型跟随语义所有者，独立协议与稳定共享契约才另设文件                     | 7.2  | [正文](../content/guidance/modules.md#l03)                     |
| `modules.md:L15` | 沿用稳定目录，新模块按业务能力和所有权归组                               | 7.2  | [正文](../content/guidance/modules.md#m01)                     |
| `modules.md:L15` | 共同变化的实现、类型、样式和测试就近放置，服从发布构建约束               | 7.2  | [正文](../content/guidance/modules.md#m02)                     |
| `modules.md:L17` | 只导出调用方需要能力，内部保持私有                                       | 7.2  | [正文](../content/guidance/modules.md#l06)                     |
| `modules.md:L17` | 使用次数不是导出或拆分的唯一依据                                         | 7.2  | [正文](../content/guidance/modules.md#l06)                     |
| `modules.md:L17` | 目录入口聚合稳定公共接口，核对无差别导出的循环与所有权问题               | 7.2  | [正文](../content/guidance/modules.md#l08)                     |
| `modules.md:L17` | 依赖遵守公共接口和方向并核对运行时初始化循环                             | 7.2  | [正文](../content/guidance/modules.md#m04)                     |
| `modules.md:L19` | 业务与 UI、终端、传输表示在必要边界转换，不逐调用增层                    | 7.2  | [正文](../content/guidance/modules.md#m03)                     |
| `modules.md:L19` | 共享模块基于已有共同语义，外观相似或未来复用可以各自保留                 | 7.2  | [正文](../content/guidance/modules.md#m06)                     |
| `modules.md:L19` | 工具优先按能力与所有者归属，避免笼统通用目录                             | 7.2  | [正文](../content/guidance/modules.md#m07)                     |
| `modules.md:L21` | 同一操作保持清楚路径并同步迁移接口调用方                                 | 7.2  | [正文](../content/guidance/modules.md#m08)                     |
| `modules.md:L21` | 兼容层只为真实兼容需求存在                                               | 7.2  | [正文](../content/guidance/modules.md#m08)                     |
| `modules.md:L25` | 消费同一可变事实时沿更新入口找到维护者和真实读取点                       | 7.2  | [正文](../content/guidance/modules.md#m05)                     |
| `modules.md:L25` | 通过所有者更新，消费者读取最新事实或派生结果                             | 7.2  | [正文](../content/guidance/modules.md#m05)                     |
| `modules.md:L25` | 角色变化后导航与权限提示从当前会话角色接口读取                           | 7.2  | [正文](../content/guidance/modules.md#m05)                     |
| `modules.md:L27` | 缓存、同步副本与历史快照明确刷新、失效或固定时间点                       | 7.2  | [正文](../content/guidance/modules.md#m05)                     |
| `modules.md:L27` | 用一次真实状态变化核对哪些调用方应读到新值                               | 7.2  | [正文](../content/guidance/modules.md#m05)                     |
| `modules.md:L27` | 含义独立的判断可以分别维护                                               | 7.2  | [正文](../content/guidance/modules.md#m06)                     |
| `modules.md:L31` | 普通 TS／JS 文件默认 kebab-case，主要组件默认 PascalCase，框架和项目优先 | 7.2  | [正文](../content/guidance/modules.md#l04)                     |
| `modules.md:L31` | 普通模块默认命名导出，框架默认导出与已有接口优先                         | 7.2  | [正文](../content/guidance/modules.md#l05)                     |
| `modules.md:L31` | 公共接口靠前且相关辅助就近排列，初始化与执行语义优先                     | 7.2  | [正文](../content/guidance/modules.md#l07)                     |
| `modules.md:L33` | 项目已有 UserService.ts 和默认导出时沿用，不批量改名或改导入             | 7.2  | [正文](../content/guidance/modules.md#无项目约定时的默认值)    |
| `modules.md:L37` | 移动职责后从受影响调用方验证原行为及状态、副作用归属                     | 7.2  | [正文](../content/guidance/modules.md#按改动检查)              |
| `modules.md:L38` | 沿新增或移动导入追到公开入口，核对实际初始化                             | 7.2  | [正文](../content/guidance/modules.md#m04)                     |
| `modules.md:L38` | 迁移核对直接调用、配置引用与动态入口                                     | 7.2  | [正文](../content/guidance/modules.md#m08)                     |
| `modules.md:L39` | 追踪同一可变条件的定义和所有消费点，包括同文件判断                       | 7.2  | [正文](../content/guidance/modules.md#可替换数据与规则一致性)  |
| `modules.md:L39` | 行为取决于样本时从数据读取条件，换样本只需改数据                         | 7.2  | [正文](../content/guidance/modules.md#可替换数据与规则一致性)  |
| `modules.md:L39` | 必须独立维护的副本以一致性检查保护                                       | 7.2  | [正文](../content/guidance/modules.md#m05)                     |

## 服务与数据边界

| 原始来源            | 工程决定                                             | 任务 | 交付位置                                                       |
| ------------------- | ---------------------------------------------------- | ---- | -------------------------------------------------------------- |
| `D01`               | 互斥阶段及受限转换采用清晰变体或状态模型             | 7.3  | [正文](../content/guidance/boundaries.md#d01)                  |
| `D02`               | 外部输入在可信边界进行必要校验和转换                 | 7.3  | [正文](../content/guidance/boundaries.md#d02)                  |
| `D02`               | 静态类型断言不能代替运行时校验                       | 7.3  | [正文](../content/guidance/boundaries.md#d02)                  |
| `D03`               | 信任已验证数据和内部契约以避免重复校验               | 7.3  | [正文](../content/guidance/boundaries.md#d03)                  |
| `D03`               | 确有破坏风险的不变量按项目策略防御检查               | 7.3  | [正文](../content/guidance/boundaries.md#d03)                  |
| `D04`               | 易混淆标识单位和值域采用领域表示                     | 7.3  | [正文](../content/guidance/boundaries.md#d04)                  |
| `D04`               | 简单局部值不强制品牌化                               | 7.3  | [正文](../content/guidance/boundaries.md#d04)                  |
| `D05`               | 业务模型从权威schema或契约派生                       | 7.3  | [正文](../content/guidance/boundaries.md#d05)                  |
| `D05`               | 跨语义边界显式映射并避免盲用传输类型                 | 7.3  | [正文](../content/guidance/boundaries.md#d05)                  |
| `D06`               | 区分缺失空集合空字符串零值及失败                     | 7.3  | [正文](../content/guidance/boundaries.md#d06)                  |
| `D06`               | 默认值遵循业务含义且不掩盖错误                       | 7.3  | [正文](../content/guidance/boundaries.md#d06)                  |
| `D07`               | 缓存索引和派生视图明确更新失效与所有权               | 7.3  | [正文](../content/guidance/boundaries.md#d07)                  |
| `D07`               | 低成本可计算数据避免保存重复状态                     | 7.3  | [正文](../content/guidance/boundaries.md#d07)                  |
| `E01`               | 按调用契约区分并传播业务失败依赖失败及不变量破坏     | 7.3  | [正文](../content/guidance/boundaries.md#e01)                  |
| `E02`               | 捕获错误后恢复补充上下文传播或在责任边界报告         | 7.3  | [正文](../content/guidance/boundaries.md#e02)                  |
| `E02`               | 捕获失败不能返回伪成功                               | 7.3  | [正文](../content/guidance/boundaries.md#e02)                  |
| `E03`               | 有处理责任的一层记录诊断上下文并避免重复打印         | 7.3  | [正文](../content/guidance/boundaries.md#e03)                  |
| `E03`               | 日志保护凭据与敏感数据                               | 7.3  | [正文](../content/guidance/boundaries.md#e03)                  |
| `E04`               | 异步工作明确等待取消和失败观察责任                   | 7.3  | [正文](../content/guidance/boundaries.md#e04)                  |
| `E04`               | 后台任务有错误处理和生命周期所有者                   | 7.3  | [正文](../content/guidance/boundaries.md#e04)                  |
| `E05`               | 竞态协调前确定结果归属过期判断和共享状态所有权       | 7.3  | [正文](../content/guidance/boundaries.md#e05)                  |
| `E06`               | 成功失败和取消路径按契约释放文件连接订阅计时器和锁   | 7.3  | [正文](../content/guidance/boundaries.md#e06)                  |
| `E07`               | 按操作语义确定重试超时及并发策略                     | 7.3  | [正文](../content/guidance/boundaries.md#e07)                  |
| `E07`               | 重试设终止条件                                       | 7.3  | [正文](../content/guidance/boundaries.md#e07)                  |
| `E07`               | 重复外部副作用检查幂等保障                           | 7.3  | [正文](../content/guidance/boundaries.md#e07)                  |
| `E08`               | 输入到路径查询命令及渲染边界采用适当防御机制         | 7.3  | [正文](../content/guidance/boundaries.md#e08)                  |
| `E08`               | 输入校验独立于操作授权检查                           | 7.3  | [正文](../content/guidance/boundaries.md#e08)                  |
| `boundaries.md:L5`  | 外部输入在可信边界校验与转换                         | 7.3  | [正文](../content/guidance/boundaries.md#d02)                  |
| `boundaries.md:L5`  | 静态断言不能代替运行时校验                           | 7.3  | [正文](../content/guidance/boundaries.md#d02)                  |
| `boundaries.md:L5`  | 区分缺失空集合空字符串零和失败                       | 7.3  | [正文](../content/guidance/boundaries.md#d06)                  |
| `boundaries.md:L5`  | 默认值服从业务且不伪装成功                           | 7.3  | [正文](../content/guidance/boundaries.md#d06)                  |
| `boundaries.md:L7`  | 互斥阶段与转换用清晰变体减少布尔同步                 | 7.3  | [正文](../content/guidance/boundaries.md#d01)                  |
| `boundaries.md:L7`  | 易混淆ID单位和值域用领域表示                         | 7.3  | [正文](../content/guidance/boundaries.md#d04)                  |
| `boundaries.md:L7`  | 简单局部值无需一律品牌化                             | 7.3  | [正文](../content/guidance/boundaries.md#d04)                  |
| `boundaries.md:L7`  | 模型从权威schema或契约派生                           | 7.3  | [正文](../content/guidance/boundaries.md#d05)                  |
| `boundaries.md:L7`  | 跨语义边界显式映射而非盲用传输模型                   | 7.3  | [正文](../content/guidance/boundaries.md#d05)                  |
| `boundaries.md:L7`  | 信任已验证数据及内部契约减少重复检查                 | 7.3  | [正文](../content/guidance/boundaries.md#d03)                  |
| `boundaries.md:L7`  | 确有风险的不变量按项目策略处理                       | 7.3  | [正文](../content/guidance/boundaries.md#d03)                  |
| `boundaries.md:L9`  | 缓存索引和派生视图明确更新失效与所有权               | 7.3  | [正文](../content/guidance/boundaries.md#d07)                  |
| `boundaries.md:L9`  | 低成本计算数据优先派生                               | 7.3  | [正文](../content/guidance/boundaries.md#d07)                  |
| `boundaries.md:L13` | 区分业务失败依赖失败及不变量破坏并按接口传播         | 7.3  | [正文](../content/guidance/boundaries.md#e01)                  |
| `boundaries.md:L13` | 捕获后恢复补充上下文传播或责任边界报告               | 7.3  | [正文](../content/guidance/boundaries.md#e02)                  |
| `boundaries.md:L13` | 不能返回伪成功                                       | 7.3  | [正文](../content/guidance/boundaries.md#e02)                  |
| `boundaries.md:L13` | 异步工作明确等待取消和失败观察责任                   | 7.3  | [正文](../content/guidance/boundaries.md#e04)                  |
| `boundaries.md:L13` | 后台任务具备生命周期和错误处理                       | 7.3  | [正文](../content/guidance/boundaries.md#e04)                  |
| `boundaries.md:L13` | 资源在成功失败取消路径按契约释放                     | 7.3  | [正文](../content/guidance/boundaries.md#e06)                  |
| `boundaries.md:L15` | 日志在责任层记录诊断上下文并避免层层重复             | 7.3  | [正文](../content/guidance/boundaries.md#e03)                  |
| `boundaries.md:L15` | 日志不得泄漏敏感数据                                 | 7.3  | [正文](../content/guidance/boundaries.md#e03)                  |
| `boundaries.md:L15` | 竞态协调先确定所有者结果归属及过期判定               | 7.3  | [正文](../content/guidance/boundaries.md#e05)                  |
| `boundaries.md:L15` | 超时重试和并发基于操作语义                           | 7.3  | [正文](../content/guidance/boundaries.md#e07)                  |
| `boundaries.md:L15` | 重试必须终止                                         | 7.3  | [正文](../content/guidance/boundaries.md#e07)                  |
| `boundaries.md:L15` | 重复外部副作用验证幂等性                             | 7.3  | [正文](../content/guidance/boundaries.md#e07)                  |
| `boundaries.md:L19` | 路径查询命令渲染输入采用校验参数化或编码             | 7.3  | [正文](../content/guidance/boundaries.md#e08)                  |
| `boundaries.md:L19` | 独立授权检查不由类型格式或用户确认替代               | 7.3  | [正文](../content/guidance/boundaries.md#e08)                  |
| `boundaries.md:L23` | 从真实入口追踪输入到校验转换和使用                   | 7.3  | [正文](../content/guidance/boundaries.md#消费者与失败路径证据) |
| `boundaries.md:L23` | 分别检查非法输入及合法但无权请求的结果与副作用       | 7.3  | [正文](../content/guidance/boundaries.md#消费者与失败路径证据) |
| `boundaries.md:L24` | 按改动选择失败取消重试或乱序路径                     | 7.3  | [正文](../content/guidance/boundaries.md#消费者与失败路径证据) |
| `boundaries.md:L24` | 观察调用方结果资源释放过期结果及重复请求的最终状态   | 7.3  | [正文](../content/guidance/boundaries.md#消费者与失败路径证据) |
| `backend.md:L3`     | 服务接口权限后台任务或副作用改动选用服务端指导       | 7.3  | [正文](../content/guidance/backend.md#适用范围与联合选用)      |
| `backend.md:L3`     | 校验错误清理联合选用运行边界                         | 7.3  | [正文](../content/guidance/backend.md#适用范围与联合选用)      |
| `backend.md:L3`     | 关系库读写结构变更联合选用数据库指导                 | 7.3  | [正文](../content/guidance/backend.md#适用范围与联合选用)      |
| `backend.md:L7`     | 从需求接口文档消费者或测试核对参数响应错误及失败状态 | 7.3  | [正文](../content/guidance/backend.md#接口契约)                |
| `backend.md:L7`     | 用接口约定确定测试预期                               | 7.3  | [正文](../content/guidance/backend.md#接口契约)                |
| `backend.md:L7`     | 旧调用方部署保持兼容范围或安排迁移                   | 7.3  | [正文](../content/guidance/backend.md#接口兼容与调用方迁移)    |
| `backend.md:L7`     | 内部调用方可同步更新时一起调整                       | 7.3  | [正文](../content/guidance/backend.md#接口兼容与调用方迁移)    |
| `backend.md:L9`     | 通过真实入口验证正常请求非法输入及业务拒绝           | 7.3  | [正文](../content/guidance/backend.md#接口契约)                |
| `backend.md:L9`     | 触发写入失败核对调用方可见结果数据及副作用           | 7.3  | [正文](../content/guidance/backend.md#接口契约)                |
| `backend.md:L9`     | 兼容变更用既有消费者调用方式复验                     | 7.3  | [正文](../content/guidance/backend.md#接口兼容与调用方迁移)    |
| `backend.md:L13`    | 按可信身份核验目标资源及操作权限                     | 7.3  | [正文](../content/guidance/backend.md#资源授权与隔离)          |
| `backend.md:L13`    | 归属租户范围从可信上下文取得并用于读写批处理         | 7.3  | [正文](../content/guidance/backend.md#资源授权与隔离)          |
| `backend.md:L13`    | 公开资源按显式公开契约处理                           | 7.3  | [正文](../content/guidance/backend.md#资源授权与隔离)          |
| `backend.md:L15`    | 有权和已登录无权身份请求同资源                       | 7.3  | [正文](../content/guidance/backend.md#资源授权与隔离)          |
| `backend.md:L15`    | 跨租户资源ID测试读写且拒绝无修改                     | 7.3  | [正文](../content/guidance/backend.md#资源授权与隔离)          |
| `backend.md:L19`    | 重试重投响应丢失时识别同次操作及其结果               | 7.3  | [正文](../content/guidance/backend.md#重试与副作用)            |
| `backend.md:L19`    | 业务约束或请求标识防止重复副作用                     | 7.3  | [正文](../content/guidance/backend.md#重试与副作用)            |
| `backend.md:L19`    | 幂等键按操作和调用方范围约束                         | 7.3  | [正文](../content/guidance/backend.md#幂等键与未知结果)        |
| `backend.md:L19`    | 相同键不同输入按契约处理                             | 7.3  | [正文](../content/guidance/backend.md#幂等键与未知结果)        |
| `backend.md:L19`    | 未知结果先查原操作或走可安全重试路径                 | 7.3  | [正文](../content/guidance/backend.md#幂等键与未知结果)        |
| `backend.md:L21`    | 隔离环境重复提交并核对实际数据任务通知副作用         | 7.3  | [正文](../content/guidance/backend.md#重试与副作用)            |
| `backend.md:L21`    | 可能竞争时验证并发提交结果                           | 7.3  | [正文](../content/guidance/backend.md#重试与副作用)            |
| `backend.md:L25`    | 按依赖调用链设置超时重试上限和取消                   | 7.3  | [正文](../content/guidance/backend.md#外部调用与后台任务)      |
| `backend.md:L25`    | 后台任务确定执行者接收完成语义及最终失败可见性       | 7.3  | [正文](../content/guidance/backend.md#外部调用与后台任务)      |
| `backend.md:L25`    | 允许尽力而为的任务按其失败策略处理                   | 7.3  | [正文](../content/guidance/backend.md#外部调用与后台任务)      |
| `backend.md:L25`    | 错误保留诊断上下文且控制敏感细节                     | 7.3  | [正文](../content/guidance/backend.md#服务诊断与信息边界)      |
| `backend.md:L27`    | 隔离触发超时依赖失败取消并核对请求结果任务状态与资源 | 7.3  | [正文](../content/guidance/backend.md#外部调用与后台任务)      |
| `database.md:L3`    | schema SQL ORM事务迁移改动选用数据库指导             | 7.3  | [正文](../content/guidance/database.md#适用引擎与验证环境)     |
| `database.md:L3`    | 按实际数据库引擎版本和迁移工具判断行为               | 7.3  | [正文](../content/guidance/database.md#适用引擎与验证环境)     |
| `database.md:L3`    | 使用隔离数据库代表数据并记录行为证据                 | 7.3  | [正文](../content/guidance/database.md#适用引擎与验证环境)     |
| `database.md:L7`    | 多入口不变量尽量用数据库必填唯一和外键约束保护       | 7.3  | [正文](../content/guidance/database.md#数据结构与约束)         |
| `database.md:L7`    | 唯一性按租户等业务范围定义                           | 7.3  | [正文](../content/guidance/database.md#数据结构与约束)         |
| `database.md:L7`    | 数据库不能表达的约束由明确写入边界维护并验证并发     | 7.3  | [正文](../content/guidance/database.md#无法直接表达的约束)     |
| `database.md:L9`    | 真实写入路径验证合法及违反约束值                     | 7.3  | [正文](../content/guidance/database.md#数据结构与约束)         |
| `database.md:L9`    | 约束失败按契约映射且已有及关联数据保持预期           | 7.3  | [正文](../content/guidance/database.md#数据结构与约束)         |
| `database.md:L13`   | 必须同时成功的写入采用明确事务边界                   | 7.3  | [正文](../content/guidance/database.md#事务与并发)             |
| `database.md:L13`   | 读后写竞态按实际隔离语义选择原子更新约束或锁         | 7.3  | [正文](../content/guidance/database.md#事务与并发)             |
| `database.md:L13`   | 事务外副作用单独约定交付及失败处理                   | 7.3  | [正文](../content/guidance/database.md#事务外副作用)           |
| `database.md:L15`   | 事务中途失败后核对最终原子性                         | 7.3  | [正文](../content/guidance/database.md#事务与并发)             |
| `database.md:L15`   | 独立连接触发竞争并核对最终状态与消费者结果           | 7.3  | [正文](../content/guidance/database.md#事务与并发)             |
| `database.md:L19`   | 查询值采用参数绑定                                   | 7.3  | [正文](../content/guidance/database.md#查询范围与成本)         |
| `database.md:L19`   | 动态列名和排序方向映射允许项                         | 7.3  | [正文](../content/guidance/database.md#查询范围与成本)         |
| `database.md:L19`   | 查询按资源权限限定可见范围且在分页前应用             | 7.3  | [正文](../content/guidance/database.md#查询范围与成本)         |
| `database.md:L21`   | 可增长集合明确结果上限与排序                         | 7.3  | [正文](../content/guidance/database.md#集合上限与稳定分页)     |
| `database.md:L21`   | 分页排序并列用可区分字段打破                         | 7.3  | [正文](../content/guidance/database.md#集合上限与稳定分页)     |
| `database.md:L21`   | 固定且明确有界小集合允许一次读取                     | 7.3  | [正文](../content/guidance/database.md#集合上限与稳定分页)     |
| `database.md:L21`   | 高频批量循环数据库访问按数据量次数决定查询或索引调整 | 7.3  | [正文](../content/guidance/database.md#查询形状与索引)         |
| `database.md:L23`   | 跨租户记录核对查询返回范围                           | 7.3  | [正文](../content/guidance/database.md#查询范围与成本)         |
| `database.md:L23`   | 含并列排序值的记录核对分页                           | 7.3  | [正文](../content/guidance/database.md#集合上限与稳定分页)     |
| `database.md:L23`   | 代表数据测量查询次数必要时看计划或耗时               | 7.3  | [正文](../content/guidance/database.md#查询形状与索引)         |
| `database.md:L27`   | schema数据变更先确认存量发布顺序与失败恢复           | 7.3  | [正文](../content/guidance/database.md#数据迁移)               |
| `database.md:L27`   | 新旧并存明确步骤兼容范围旧版退出后移除依赖           | 7.3  | [正文](../content/guidance/database.md#数据迁移)               |
| `database.md:L27`   | 可停机协调升级项目按实际停机方案验证                 | 7.3  | [正文](../content/guidance/database.md#数据迁移)               |
| `database.md:L29`   | 代表性旧schema数据迁移核对约束回填和应用读写         | 7.3  | [正文](../content/guidance/database.md#数据迁移)               |
| `database.md:L29`   | 滚动发布验证新旧消费者                               | 7.3  | [正文](../content/guidance/database.md#数据迁移)               |
| `database.md:L29`   | 大回填检查耗时锁及中断后继续或恢复                   | 7.3  | [正文](../content/guidance/database.md#大批量回填与中断恢复)   |

## 界面、CSS 与 React

| 原始来源          | 工程决定                                         | 任务 | 交付位置                                                   |
| ----------------- | ------------------------------------------------ | ---- | ---------------------------------------------------------- |
| `B01`             | 复用项目组件、设计变量与已有样式方案             | 7.4  | [正文](../content/guidance/frontend.md#b01)                |
| `B02`             | 按实际所有者放置局部样式与共享 token             | 7.4  | [正文](../content/guidance/frontend.md#b02)                |
| `B03`             | 加载、空、失败、成功忠实表达异步结果             | 7.4  | [正文](../content/guidance/frontend.md#b03)                |
| `B04`             | 核对交互语义、名称、键盘与焦点                   | 7.4  | [正文](../content/guidance/frontend.md#b04)                |
| `B05`             | 根据实际视口与内容检查布局溢出和遮挡             | 7.4  | [正文](../content/guidance/frontend.md#b05)                |
| `B06`             | 按项目策略或稳定交互职责判断库组件包装           | 7.4  | [正文](../content/guidance/frontend.md#b06)                |
| `B07`             | 定制或更新 shadcn/ui 组件时核对本地接口与调用方  | 7.4  | [正文](../content/guidance/frontend.md#b07)                |
| `CSS01`           | 选择表达用途的类名并核对选择器范围               | 7.4  | [正文](../content/guidance/css.md#css01)                   |
| `CSS02`           | 核对生效声明及共享选择器和变量的影响范围         | 7.4  | [正文](../content/guidance/css.md#css02)                   |
| `CSS03`           | 使用属性简写及等价的值写法时保留原义             | 7.4  | [正文](../content/guidance/css.md#css03)                   |
| `CSS04`           | 保留有语义的声明顺序和兼容回退                   | 7.4  | [正文](../content/guidance/css.md#css04)                   |
| `CSS05`           | 按使用位置与变化原因拆分样式，复核加载与级联     | 7.4  | [正文](../content/guidance/css.md#css05)                   |
| `CSS06`           | 核对 Tailwind CSS 类名的生成范围与冲突结果       | 7.4  | [正文](../content/guidance/css.md#css06)                   |
| `C01`             | 按可命名 UI 职责划分组件而非按行数               | 7.4  | [正文](../content/guidance/react.md#c01)                   |
| `C02`             | 根据独立状态、交互、复用或领域职责提取组件       | 7.4  | [正文](../content/guidance/react.md#c02)                   |
| `C03`             | 判断透传父级细节的拆分是否降低复杂度             | 7.4  | [正文](../content/guidance/react.md#c03)                   |
| `C04`             | 区分权威状态、派生值与独立编辑草稿               | 7.4  | [正文](../content/guidance/react.md#c04)                   |
| `C05`             | 用明确 Props 变体表达互斥使用模式                | 7.4  | [正文](../content/guidance/react.md#c05)                   |
| `C06`             | 保持渲染幂等、无外部副作用且不修改输入           | 7.4  | [正文](../content/guidance/react.md#c06)                   |
| `C07`             | 按项目版本区分普通 Hooks 与 use 特例             | 7.4  | [正文](../content/guidance/react.md#c07)                   |
| `C08`             | 按可命名能力与生命周期提取 Hook                  | 7.4  | [正文](../content/guidance/react.md#c08)                   |
| `C09`             | 区分用户事件与外部同步并处理清理及过期结果       | 7.4  | [正文](../content/guidance/react.md#c09)                   |
| `C10`             | 核对列表身份、受控输入和组件生命周期             | 7.4  | [正文](../content/guidance/react.md#c10)                   |
| `C11`             | 按性能证据或引用契约选择记忆化                   | 7.4  | [正文](../content/guidance/react.md#c11)                   |
| `C12`             | 同概念同构项默认复用或定义具名数据并遍历渲染     | 7.4  | [正文](../content/guidance/react.md#c12)                   |
| `frontend.md:L3`  | 原生网页与框架项目均按 UI 改动读取适用条目       | 7.4  | [正文](../content/guidance/frontend.md#适用范围与版本)     |
| `frontend.md:L7`  | 复用已有组件与设计变量保持布局间距交互一致       | 7.4  | [正文](../content/guidance/frontend.md#b01)                |
| `frontend.md:L7`  | 目标项目使用 CSS Modules 时继续沿用              | 7.4  | [正文](../content/guidance/frontend.md#b01)                |
| `frontend.md:L9`  | 局部样式就近且共享 token 归实际所有者            | 7.4  | [正文](../content/guidance/frontend.md#b02)                |
| `frontend.md:L9`  | 只复用一个值不建立额外共享系统                   | 7.4  | [正文](../content/guidance/frontend.md#b02)                |
| `frontend.md:L9`  | 库组件包装承担项目策略或稳定交互职责             | 7.4  | [正文](../content/guidance/frontend.md#b06)                |
| `frontend.md:L9`  | 仅改名透传属性的包装需要证明价值                 | 7.4  | [正文](../content/guidance/frontend.md#b06)                |
| `frontend.md:L11` | 按任务表达加载空失败成功状态                     | 7.4  | [正文](../content/guidance/frontend.md#b03)                |
| `frontend.md:L11` | 异步失败不能呈现为成功                           | 7.4  | [正文](../content/guidance/frontend.md#b03)                |
| `frontend.md:L11` | 交互语义与可访问名称满足支持目标                 | 7.4  | [正文](../content/guidance/frontend.md#b04)                |
| `frontend.md:L11` | 键盘操作与焦点行为满足支持目标                   | 7.4  | [正文](../content/guidance/frontend.md#b04)                |
| `frontend.md:L13` | 用实际视口长内容及交互状态检查溢出遮挡           | 7.4  | [正文](../content/guidance/frontend.md#b05)                |
| `frontend.md:L13` | 优先按内容与容器约束解决布局问题                 | 7.4  | [正文](../content/guidance/frontend.md#b05)                |
| `frontend.md:L13` | 分别报告行为结构显示的真实验证范围               | 7.4  | [正文](../content/guidance/frontend.md#布局与行为证据)     |
| `react.md:L3`     | 按类型模块或布局可访问性补读对应专项             | 7.4  | [正文](../content/guidance/react.md#适用范围与版本)        |
| `react.md:L7`     | 组件写法与 JSX 格式沿用项目有效约定              | 7.4  | [正文](../content/guidance/react.md#组件命名与声明)        |
| `react.md:L7`     | 项目 JSX 格式配置覆盖默认排版                    | 7.4  | [正文](../content/guidance/react.md#jsx-排版)              |
| `react.md:L9`     | 组件用 PascalCase 且默认命名函数声明             | 7.4  | [正文](../content/guidance/react.md#组件命名与声明)        |
| `react.md:L10`    | 短标签一行多行属性每行一个且返回用括号           | 7.4  | [正文](../content/guidance/react.md#jsx-排版)              |
| `react.md:L12`    | Grafana 声明风格只是参考而非 React 要求          | 7.4  | [正文](../content/guidance/react.md#组件命名与声明)        |
| `react.md:L12`    | Airbnb 排版与旧 React 指南不要求迁移到早期类组件 | 7.4  | [正文](../content/guidance/react.md#jsx-排版)              |
| `react.md:L16`    | 状态明确所有者可计算值派生且草稿单独说明         | 7.4  | [正文](../content/guidance/react.md#c04)                   |
| `react.md:L16`    | 渲染幂等不产生副作用不修改输入或外部对象         | 7.4  | [正文](../content/guidance/react.md#c06)                   |
| `react.md:L16`    | 普通 Hooks 顶层调用特殊 API 按版本契约           | 7.4  | [正文](../content/guidance/react.md#c07)                   |
| `react.md:L18`    | 按 UI 职责数据交互复用边界划分组件               | 7.4  | [正文](../content/guidance/react.md#c01)                   |
| `react.md:L18`    | 独立状态复杂交互稳定复用领域职责支持提取         | 7.4  | [正文](../content/guidance/react.md#c02)                   |
| `react.md:L18`    | 简单容器与短 JSX 可留父组件                      | 7.4  | [正文](../content/guidance/react.md#c01)                   |
| `react.md:L18`    | 转发局部细节却不隐藏复杂度时重评拆分             | 7.4  | [正文](../content/guidance/react.md#c03)                   |
| `react.md:L18`    | Props 使用契约及互斥模式需要明确变体             | 7.4  | [正文](../content/guidance/react.md#c05)                   |
| `react.md:L20`    | 地址编辑的校验保存草稿可以独立归属               | 7.4  | [正文](../content/guidance/react.md#c02)                   |
| `react.md:L20`    | 一行总价不因 JSX 行数提取组件                    | 7.4  | [正文](../content/guidance/react.md#c01)                   |
| `react.md:L20`    | 相关状态有具名能力复用或生命周期才提取 Hook      | 7.4  | [正文](../content/guidance/react.md#c08)                   |
| `react.md:L22`    | 用户动作在事件处理处完成外部同步使用 Effect      | 7.4  | [正文](../content/guidance/react.md#c09)                   |
| `react.md:L22`    | Effect 核对依赖清理和过期结果                    | 7.4  | [正文](../content/guidance/react.md#c09)                   |
| `react.md:L22`    | 受控输入生命周期遵守框架契约                     | 7.4  | [正文](../content/guidance/react.md#受控输入与状态保留)    |
| `react.md:L22`    | 避免渲染中重新定义组件导致无意状态重置           | 7.4  | [正文](../content/guidance/react.md#受控输入与状态保留)    |
| `react.md:L22`    | 记忆化基于性能问题或引用稳定性契约               | 7.4  | [正文](../content/guidance/react.md#c11)                   |
| `react.md:L26`    | 同构项差异放数据并共用 JSX                       | 7.4  | [正文](../content/guidance/react.md#c12)                   |
| `react.md:L26`    | 少量独立结构与交互的控件可直接 JSX               | 7.4  | [正文](../content/guidance/react.md#c12)                   |
| `react.md:L26`    | 每个枚举成员需配置时检查映射完整性               | 7.4  | [正文](../content/guidance/typescript.md#有限集合完整覆盖) |
| `react.md:L28`    | 列表 key 来源数据且同级唯一                      | 7.4  | [正文](../content/guidance/react.md#c10)                   |
| `react.md:L28`    | 插入删除重排后同项 key 保持稳定                  | 7.4  | [正文](../content/guidance/react.md#c10)                   |
| `react.md:L32`    | 从可变列表 UI 操作核对内容与局部状态对应         | 7.4  | [正文](../content/guidance/react.md#按改动检查)            |
| `react.md:L33`    | 沿 Props 与事件找到状态唯一所有者                | 7.4  | [正文](../content/guidance/react.md#c04)                   |
| `react.md:L33`    | 子组件接口须可独立说明职责                       | 7.4  | [正文](../content/guidance/react.md#c02)                   |
| `react.md:L33`    | 验证切换重排重渲染的状态保留和重置               | 7.4  | [正文](../content/guidance/react.md#按改动检查)            |
| `C10`             | 核对受控输入和组件树身份的生命周期契约           | 7.4  | [正文](../content/guidance/react.md#受控输入与状态保留)    |

## 语言专项

| 原始来源            | 工程决定                                                  | 任务 | 交付位置                                                   |
| ------------------- | --------------------------------------------------------- | ---- | ---------------------------------------------------------- |
| `TS01`              | 实际校验未知输入并核对类型守卫谓词                        | 7.5  | [正文](../content/guidance/typescript.md#ts01)             |
| `TS02`              | 用判别联合表达互斥状态并检查分支完整                      | 7.5  | [正文](../content/guidance/typescript.md#ts02)             |
| `TS03`              | 稳定公开返回契约并保留清晰局部推断                        | 7.5  | [正文](../content/guidance/typescript.md#ts03)             |
| `TS04`              | 按项目风格及 this 语义选择函数声明或箭头                  | 7.5  | [正文](../content/guidance/typescript.md#ts04)             |
| `TS05`              | 核对模块配置、类型导入及实际加载产物                      | 7.5  | [正文](../content/guidance/typescript.md#ts05)             |
| `PY01`              | 按项目兼容契约选择 Python 名称                            | 7.5  | [正文](../content/guidance/python.md#py01)                 |
| `PY02`              | 按生效工具配置格式化并使用显式导入                        | 7.5  | [正文](../content/guidance/python.md#py02)                 |
| `PY03`              | 核对上下文资源释放、异常范围与原因                        | 7.5  | [正文](../content/guidance/python.md#py03)                 |
| `PY04`              | 按生命周期初始化可变值并检查导入、阻塞及校验              | 7.5  | [正文](../content/guidance/python.md#py04)                 |
| `PY05`              | 在相同流程中提取具名差异并按职责组织记录                  | 7.5  | [正文](../content/guidance/python.md#py05)                 |
| `PY06`              | 按控制流复杂度选择推导式或显式循环                        | 7.5  | [正文](../content/guidance/python.md#py06)                 |
| `RS01`              | 按目标工具链及 rustfmt 配置限制格式改动                   | 7.5  | [正文](../content/guidance/rust.md#rs01)                   |
| `RS02`              | 以 Option 或 Result 表达缺失和可恢复失败                  | 7.5  | [正文](../content/guidance/rust.md#rs02)                   |
| `RS03`              | 按所有权和生命周期选择借用、持有或克隆                    | 7.5  | [正文](../content/guidance/rust.md#rs03)                   |
| `RS04`              | 建立和维护 unsafe 安全不变量                              | 7.5  | [正文](../content/guidance/rust.md#rs04)                   |
| `RS05`              | 按职责组织 Rust 模块与公开导入边界                        | 7.5  | [正文](../content/guidance/rust.md#rs05)                   |
| `RS06`              | 只读内容使用借用切片并检查调用方分配                      | 7.5  | [正文](../content/guidance/rust.md#rs06)                   |
| `RS07`              | 按调用处语义选布尔或枚举并控制库接口泛化                  | 7.5  | [正文](../content/guidance/rust.md#rs07)                   |
| `typescript.md:L3`  | 专项与数据边界文件模块行为验证组合使用                    | 7.5  | [正文](../content/guidance/typescript.md#适用范围与版本)   |
| `typescript.md:L7`  | unknown 经运行时检查收窄外部值                            | 7.5  | [正文](../content/guidance/typescript.md#ts01)             |
| `typescript.md:L7`  | any 断言非空断言与谓词声明不证明验证                      | 7.5  | [正文](../content/guidance/typescript.md#ts01)             |
| `typescript.md:L7`  | 局部互操作说明依据且检查守卫实现满足谓词                  | 7.5  | [正文](../content/guidance/typescript.md#ts01)             |
| `typescript.md:L8`  | 模块语法路径类型导入符合编译配置及运行时                  | 7.5  | [正文](../content/guidance/typescript.md#ts05)             |
| `typescript.md:L8`  | 以实际构建运行核对而不只看编辑器诊断                      | 7.5  | [正文](../content/guidance/typescript.md#ts05)             |
| `typescript.md:L12` | 互斥状态用判别联合而非全可选字段                          | 7.5  | [正文](../content/guidance/typescript.md#ts02)             |
| `typescript.md:L12` | 新增变体检查相关分支完整性                                | 7.5  | [正文](../content/guidance/typescript.md#ts02)             |
| `typescript.md:L14` | 有限集合成员类型从权威定义派生                            | 7.5  | [正文](../content/guidance/typescript.md#有限集合完整覆盖) |
| `typescript.md:L14` | Record 或穷尽分支使新增成员遗漏产生诊断                   | 7.5  | [正文](../content/guidance/typescript.md#有限集合完整覆盖) |
| `typescript.md:L14` | 共享默认处理需有业务契约                                  | 7.5  | [正文](../content/guidance/typescript.md#有限集合完整覆盖) |
| `typescript.md:L18` | 命名格式模块约定优先采用项目配置                          | 7.5  | [正文](../content/guidance/typescript.md#命名与约定覆盖)   |
| `typescript.md:L20` | 变量参数函数 camelCase 类型类接口 PascalCase              | 7.5  | [正文](../content/guidance/typescript.md#命名与约定覆盖)   |
| `typescript.md:L21` | 默认命名函数声明与短箭头回调                              | 7.5  | [正文](../content/guidance/typescript.md#ts04)             |
| `typescript.md:L21` | 按调用契约保留特定 this 行为                              | 7.5  | [正文](../content/guidance/typescript.md#ts04)             |
| `typescript.md:L22` | 跨模块依赖的公开返回形状显式稳定                          | 7.5  | [正文](../content/guidance/typescript.md#ts03)             |
| `typescript.md:L22` | 清晰局部类型交给推断                                      | 7.5  | [正文](../content/guidance/typescript.md#ts03)             |
| `typescript.md:L24` | 项目箭头导出与 camelCase 文件名优先且不批量迁移           | 7.5  | [正文](../content/guidance/typescript.md#命名与约定覆盖)   |
| `typescript.md:L26` | Google 与 Airbnb 作为有适用范围的参考且旧 JS 指南停止更新 | 7.5  | [正文](../content/guidance/typescript.md#命名与约定覆盖)   |
| `typescript.md:L30` | 合法与近似合法输入逐项验证守卫实际结果                    | 7.5  | [正文](../content/guidance/typescript.md#ts01)             |
| `typescript.md:L31` | 公开类型与变体变更检查消费者并运行类型检查                | 7.5  | [正文](../content/guidance/typescript.md#按改动检查)       |
| `typescript.md:L31` | 模块导入改动检查实际产物入口运行                          | 7.5  | [正文](../content/guidance/typescript.md#ts05)             |
| `typescript.md:L32` | 新增成员缺配置或分支应产生类型错误                        | 7.5  | [正文](../content/guidance/typescript.md#有限集合完整覆盖) |
| `python.md:L3`      | 语言专项补充通用接口资源错误与验证要求                    | 7.5  | [正文](../content/guidance/python.md#适用范围与版本)       |
| `python.md:L7`      | 按 Python 默认命名约定命名模块函数类常量                  | 7.5  | [正文](../content/guidance/python.md#py01)                 |
| `python.md:L7`      | 项目配置决定格式导入无约定参考 PEP 8                      | 7.5  | [正文](../content/guidance/python.md#py02)                 |
| `python.md:L7`      | 显式导入且遵守包公共入口                                  | 7.5  | [正文](../content/guidance/python.md#py02)                 |
| `python.md:L7`      | 保留公开名称并在协议边界转换外部字段命名                  | 7.5  | [正文](../content/guidance/python.md#py01)                 |
| `python.md:L9`      | 业务职责组织且配置和私有辅助就近放置                      | 7.5  | [正文](../content/guidance/python.md#模块职责与初始化)     |
| `python.md:L9`      | 独立使用或变化原因才拆分模块                              | 7.5  | [正文](../content/guidance/python.md#模块职责与初始化)     |
| `python.md:L9`      | 导入保留定义静态配置并将服务连接放启动入口                | 7.5  | [正文](../content/guidance/python.md#模块职责与初始化)     |
| `python.md:L13`     | 相同操作不同输入时先选值再共享处理                        | 7.5  | [正文](../content/guidance/python.md#py05)                 |
| `python.md:L13`     | 操作或失败策略不同时保留独立分支                          | 7.5  | [正文](../content/guidance/python.md#py05)                 |
| `python.md:L15`     | 稳定重复字符串键记录考虑领域类型或 dataclass              | 7.5  | [正文](../content/guidance/python.md#稳定记录与边界转换)   |
| `python.md:L15`     | 局部小字典和协议原对象可以保留                            | 7.5  | [正文](../content/guidance/python.md#稳定记录与边界转换)   |
| `python.md:L15`     | 外部输入实际校验后再转内部模型                            | 7.5  | [正文](../content/guidance/python.md#稳定记录与边界转换)   |
| `python.md:L17`     | 简单过滤转换使用推导式                                    | 7.5  | [正文](../content/guidance/python.md#py06)                 |
| `python.md:L17`     | 复杂遍历分支失败和副作用使用显式循环                      | 7.5  | [正文](../content/guidance/python.md#py06)                 |
| `python.md:L21`     | 合适 with 或 async with 管理资源生命周期                  | 7.5  | [正文](../content/guidance/python.md#py03)                 |
| `python.md:L21`     | 缩小 try 范围只捕获当前层能处理异常                       | 7.5  | [正文](../content/guidance/python.md#异常范围与原因)       |
| `python.md:L21`     | 业务契约需要时转换错误意外异常继续传播                    | 7.5  | [正文](../content/guidance/python.md#异常范围与原因)       |
| `python.md:L21`     | 转换业务异常用 raise from 保留原因                        | 7.5  | [正文](../content/guidance/python.md#异常范围与原因)       |
| `python.md:L23`     | 每次调用独立可变值在函数体初始化                          | 7.5  | [正文](../content/guidance/python.md#py04)                 |
| `python.md:L23`     | 数据类用 default_factory 保持实例独立                     | 7.5  | [正文](../content/guidance/python.md#py04)                 |
| `python.md:L23`     | 类型提示配合实际边界校验                                  | 7.5  | [正文](../content/guidance/python.md#异步阻塞与输入校验)   |
| `python.md:L23`     | 异步调用链按项目约定处理阻塞 I/O                          | 7.5  | [正文](../content/guidance/python.md#异步阻塞与输入校验)   |
| `python.md:L27`     | 共用流程验证受影响分支结果                                | 7.5  | [正文](../content/guidance/python.md#按改动检查)           |
| `python.md:L27`     | 项目允许配置扩展时验证新增配置被消费                      | 7.5  | [正文](../content/guidance/python.md#py05)                 |
| `python.md:L28`     | 检查 try 范围 except 类型与对应失败结果                   | 7.5  | [正文](../content/guidance/python.md#异常范围与原因)       |
| `python.md:L28`     | 首次默认数据变更不污染后续调用或实例                      | 7.5  | [正文](../content/guidance/python.md#py04)                 |
| `python.md:L30`     | 使用实际环境项目检查并报告覆盖范围                        | 7.5  | [正文](../content/guidance/python.md#按改动检查)           |
| `rust.md:L3`        | 语言专项补充接口资源错误与验证要求                        | 7.5  | [正文](../content/guidance/rust.md#适用范围与版本)         |
| `rust.md:L5`        | 按项目 rustfmt 配置或工具链默认格式                       | 7.5  | [正文](../content/guidance/rust.md#rs01)                   |
| `rust.md:L5`        | 尊重工作区覆盖且不格式化无关 crate                        | 7.5  | [正文](../content/guidance/rust.md#rs01)                   |
| `rust.md:L9`        | 模块文件名表达主要职责并由职责模块拥有实现                | 7.5  | [正文](../content/guidance/rust.md#rs05)                   |
| `rust.md:L9`        | 入口声明模块组织入口和稳定公共再导出                      | 7.5  | [正文](../content/guidance/rust.md#rs05)                   |
| `rust.md:L9`        | 业务显式导入且 prelude 或局部测试按项目例外               | 7.5  | [正文](../content/guidance/rust.md#rs05)                   |
| `rust.md:L11`       | 按所有权生命周期共享需求选借用持有克隆                    | 7.5  | [正文](../content/guidance/rust.md#rs03)                   |
| `rust.md:L11`       | 只读文本或连续元素优先 str 或切片借用                     | 7.5  | [正文](../content/guidance/rust.md#rs06)                   |
| `rust.md:L11`       | 所有权或容器能力需求应体现在签名                          | 7.5  | [正文](../content/guidance/rust.md#rs06)                   |
| `rust.md:L13`       | 调用处明显的布尔值可保留                                  | 7.5  | [正文](../content/guidance/rust.md#rs07)                   |
| `rust.md:L13`       | 不清楚的业务模式用明确枚举表达                            | 7.5  | [正文](../content/guidance/rust.md#rs07)                   |
| `rust.md:L13`       | 内部接口满足当前需求公共库按实际复用泛化                  | 7.5  | [正文](../content/guidance/rust.md#rs07)                   |
| `rust.md:L17`       | 预期缺失不需原因时 Option                                 | 7.5  | [正文](../content/guidance/rust.md#rs02)                   |
| `rust.md:L17`       | 可恢复且需原因的失败 Result                               | 7.5  | [正文](../content/guidance/rust.md#rs02)                   |
| `rust.md:L17`       | 正常失败处理或传播                                        | 7.5  | [正文](../content/guidance/rust.md#rs02)                   |
| `rust.md:L17`       | panic 与 unwrap 必须有前置条件或终止契约                  | 7.5  | [正文](../content/guidance/rust.md#终止与前置条件)         |
| `rust.md:L19`       | unsafe 明确不变量成立理由和维护者                         | 7.5  | [正文](../content/guidance/rust.md#rs04)                   |
| `rust.md:L19`       | unsafe 限定范围且复用已有检查                             | 7.5  | [正文](../content/guidance/rust.md#rs04)                   |
| `rust.md:L23`       | 从调用处核对模式可读借用可用所有权用途                    | 7.5  | [正文](../content/guidance/rust.md#按改动检查)             |
| `rust.md:L23`       | 签名变化导致的克隆分配逐处检查必要性                      | 7.5  | [正文](../content/guidance/rust.md#rs06)                   |
| `rust.md:L24`       | 从调用方区分缺失可恢复失败不变量破坏                      | 7.5  | [正文](../content/guidance/rust.md#rs02)                   |
| `rust.md:L24`       | 在实际路径核对 unsafe unwrap 前提                         | 7.5  | [正文](../content/guidance/rust.md#按改动检查)             |
| `rust.md:L26`       | 按 crate 功能选择构建测试检查并报告真实结果               | 7.5  | [正文](../content/guidance/rust.md#按改动检查)             |
| `PY03`              | 缩小异常捕获范围并保留转换原因                            | 7.5  | [正文](../content/guidance/python.md#异常范围与原因)       |
| `PY04`              | 核对导入时副作用与明确启动入口                            | 7.5  | [正文](../content/guidance/python.md#模块职责与初始化)     |
| `PY04`              | 核对异步阻塞及外部输入实际校验                            | 7.5  | [正文](../content/guidance/python.md#异步阻塞与输入校验)   |
| `PY05`              | 按需要将稳定记录转为领域类型                              | 7.5  | [正文](../content/guidance/python.md#稳定记录与边界转换)   |

## 项目约定、测试与审查

| 原始来源                | 工程决定                                                     | 任务 | 交付位置                                                                 |
| ----------------------- | ------------------------------------------------------------ | ---- | ------------------------------------------------------------------------ |
| `V01`                   | 怎样从需求得到可证伪的测试预期                               | 7.6  | [正文](../content/guidance/testing.md#v01)                               |
| `V02`                   | 内部重构后哪些接口断言应继续成立                             | 7.6  | [正文](../content/guidance/testing.md#v02)                               |
| `V03`                   | 区分测试先行、事后补测和其他验证的执行过程，由项目工作流记录 | 7.6  | 外部流程（见本行说明）                                                   |
| `V04`                   | 何时使用真实依赖或契约一致的替身                             | 7.6  | [正文](../content/guidance/testing.md#v04)                               |
| `V05`                   | 怎样确认诊断对应本次提交的文件版本                           | 7.6  | [正文](../content/guidance/verification.md#v05)                          |
| `V06`                   | 格式、类型或集成检查分别能证明什么                           | 7.6  | [正文](../content/guidance/verification.md#v06)                          |
| `V07`                   | 接口变更要覆盖哪些调用方并保留已有编辑                       | 7.6  | [正文](../content/guidance/implementation.md#v07)                        |
| `V08`                   | 删除前怎样核查动态加载与包外调用                             | 7.6  | [正文](../content/guidance/implementation.md#v08)                        |
| `TD01`                  | 读取项目测试框架和既有契约并复用检查能力                     | 7.6  | [正文](../content/guidance/verification.md#v06)                          |
| `TD01`                  | 确定测试先行策略及执行顺序由项目工作流负责                   | 7.6  | 外部流程（见本行说明）                                                   |
| `TD02`                  | 通过一个可观察的产品切片定义测试边界                         | 7.6  | [正文](../content/guidance/testing.md#v02)                               |
| `TD02`                  | 规定每次循环的先后次序属于项目实施过程                       | 7.6  | 外部流程（见本行说明）                                                   |
| `TD03`                  | 红灯是否观察到及其执行顺序属于 TDD 过程日志                  | 7.6  | 外部流程（见本行说明）                                                   |
| `TD03`                  | 区分断言失败与环境故障的诊断依据                             | 7.6  | [正文](../content/guidance/verification.md#v05)                          |
| `TD04`                  | 为取得红灯先建最小骨架的操作顺序由项目工作流控制             | 7.6  | 外部流程（见本行说明）                                                   |
| `TD05`                  | 确认首次通过的测试能区分正确与错误行为                       | 7.6  | [正文](../content/guidance/testing.md#v01)                               |
| `TD05`                  | 何时取得首个红灯由原始运行日志证明                           | 7.6  | 外部流程（见本行说明）                                                   |
| `TD06`                  | 当前需求需要多少实现、配置或抽象                             | 7.6  | [正文](../content/guidance/implementation.md#完成最小而完整的改动)       |
| `TD06`                  | 安排绿灯实现步骤由项目实施流程负责                           | 7.6  | 外部流程（见本行说明）                                                   |
| `TD07`                  | 测试是否因删除契约断言而失去区分能力                         | 7.6  | [正文](../content/guidance/testing.md#v01)                               |
| `TD07`                  | 执行同一测试确认变绿的时间顺序由项目工作流记录               | 7.6  | 外部流程（见本行说明）                                                   |
| `TD08`                  | 保持行为的重构是否超出授权范围                               | 7.6  | [正文](../content/guidance/implementation.md#v07)                        |
| `TD08`                  | 先绿后重构的执行顺序由项目工作流管理                         | 7.6  | 外部流程（见本行说明）                                                   |
| `TD09`                  | 区分重构与新行为的授权边界                                   | 7.6  | [正文](../content/guidance/implementation.md#v07)                        |
| `TD09`                  | 开启下一轮红灯或重跑测试的顺序属于项目工作流                 | 7.6  | 外部流程（见本行说明）                                                   |
| `TD10`                  | 从局部证据能否得出集成或全项目结论                           | 7.6  | [正文](../content/guidance/verification.md#v06)                          |
| `TD10`                  | 实际安排回归运行次序由项目实施流程负责                       | 7.6  | 外部流程（见本行说明）                                                   |
| `TD11`                  | 测试是否进入产品接口                                         | 7.6  | [正文](../content/guidance/testing.md#v02)                               |
| `TD11`                  | 预期值是否独立于被测实现                                     | 7.6  | [正文](../content/guidance/testing.md#v01)                               |
| `TD11`                  | 替身是否只替代外部边界                                       | 7.6  | [正文](../content/guidance/testing.md#v04)                               |
| `TD12`                  | 测试难写时怎样分离状态和副作用                               | 7.6  | [正文](../content/guidance/testing.md#td12)                              |
| `TD13`                  | 怎样验证重试、取消及异步完成的时刻                           | 7.6  | [正文](../content/guidance/testing.md#td13)                              |
| `TD14`                  | 保留既有代码和其他人的工作                                   | 7.6  | [正文](../content/guidance/implementation.md#v07)                        |
| `TD14`                  | 事后补测与先行测试的历史归类由项目维护者记录                 | 7.6  | 外部流程（见本行说明）                                                   |
| `TD15`                  | 红绿重构全过程、失败先行的原始证明由外部工作流保存           | 7.6  | 外部流程（见本行说明）                                                   |
| `TD16`                  | 交付证据缺失时如何报告未覆盖部分                             | 7.6  | [正文](../content/guidance/verification.md#划定报告范围并复核修正)       |
| `TD16`                  | 选择替代 TDD 流程及取得用户确认属于项目执行责任              | 7.6  | 外部流程（见本行说明）                                                   |
| `implementation.md:L3`  | 定位目标目录真正生效的工具配置和版本                         | 7.6  | [正文](../content/guidance/implementation.md#判断项目约定的优先级)       |
| `implementation.md:L3`  | 核实同类实现的语义并在缺少本地依据时查公开指南               | 7.6  | [正文](../content/guidance/implementation.md#判断项目约定的优先级)       |
| `implementation.md:L5`  | 区分规则强度                                                 | 7.6  | [正文](../content/guidance/implementation.md#区分正确性与风格建议)       |
| `implementation.md:L7`  | 既有代码与语言语义或数据安全冲突时如何判定                   | 7.6  | [正文](../content/guidance/implementation.md#区分正确性与风格建议)       |
| `implementation.md:L8`  | 何时采用有条件的结构建议                                     | 7.6  | [正文](../content/guidance/implementation.md#区分正确性与风格建议)       |
| `implementation.md:L9`  | 缺少项目约定时采用哪个默认值                                 | 7.6  | [正文](../content/guidance/implementation.md#判断项目约定的优先级)       |
| `implementation.md:L11` | 项目偏好与正确性契约冲突时如何处理                           | 7.6  | [正文](../content/guidance/implementation.md#区分正确性与风格建议)       |
| `implementation.md:L15` | 交接目标模块的适用正文、本地依据和例外                       | 7.6  | [正文](../content/guidance/implementation.md#向实际写入者交接指导)       |
| `implementation.md:L15` | 接手者只收到引用时先补读适用正文                             | 7.6  | [正文](../content/guidance/implementation.md#向实际写入者交接指导)       |
| `implementation.md:L17` | 交接目录覆盖项或接口定义与调用位置                           | 7.6  | [正文](../content/guidance/implementation.md#向实际写入者交接指导)       |
| `implementation.md:L21` | 长文件中新增独立职责应落在哪个模块                           | 7.6  | [正文](../content/guidance/implementation.md#完成最小而完整的改动)       |
| `implementation.md:L23` | 何时复用现有路径、标准库与已安装依赖                         | 7.6  | [正文](../content/guidance/implementation.md#完成最小而完整的改动)       |
| `implementation.md:L23` | 为新抽象或配置指出现有消费者                                 | 7.6  | [正文](../content/guidance/implementation.md#完成最小而完整的改动)       |
| `implementation.md:L25` | 变更接口后核对类型、夹具和发布契约                           | 7.6  | [正文](../content/guidance/implementation.md#v07)                        |
| `implementation.md:L25` | 保留输入校验、恢复、数据安全和无障碍条件                     | 7.6  | [正文](../content/guidance/implementation.md#完成最小而完整的改动)       |
| `implementation.md:L25` | 删除代码前核查直接、动态和兼容入口                           | 7.6  | [正文](../content/guidance/implementation.md#v08)                        |
| `implementation.md:L27` | 通过接口、类型或已有工具约束重复错误                         | 7.6  | [正文](../content/guidance/implementation.md#为重复错误设置可核实的约束) |
| `implementation.md:L27` | 用反例验证约束并保留需权衡的人工判断                         | 7.6  | [正文](../content/guidance/implementation.md#为重复错误设置可核实的约束) |
| `implementation.md:L29` | 核对依赖、配置、转发和兼容层的必要性                         | 7.6  | [正文](../content/guidance/implementation.md#完成最小而完整的改动)       |
| `implementation.md:L29` | 保留已有编辑并核实错误路径的覆盖                             | 7.6  | [正文](../content/guidance/implementation.md#v07)                        |
| `testing.md:L3`         | 从产品入口检查输入、结果与副作用                             | 7.6  | [正文](../content/guidance/testing.md#v02)                               |
| `testing.md:L3`         | 预期值能否独立揭示产品公式出错                               | 7.6  | [正文](../content/guidance/testing.md#v01)                               |
| `testing.md:L3`         | 辨认只断言替身本身的无效测试                                 | 7.6  | [正文](../content/guidance/testing.md#v04)                               |
| `testing.md:L5`         | 选择能区分边界规则的输入                                     | 7.6  | [正文](../content/guidance/testing.md#v01)                               |
| `testing.md:L5`         | 替身是否保留真实边界的失败语义                               | 7.6  | [正文](../content/guidance/testing.md#v04)                               |
| `testing.md:L5`         | 调用次序或次数何时属于外部契约                               | 7.6  | [正文](../content/guidance/testing.md#v02)                               |
| `testing.md:L5`         | 夹具如何展示关键输入并避免跨例污染                           | 7.6  | [正文](../content/guidance/testing.md#夹具的输入与隔离)                  |
| `verification.md:L3`    | 用交付版本、源码位置和原始诊断支撑结论                       | 7.6  | [正文](../content/guidance/verification.md#v05)                          |
| `verification.md:L3`    | 工具实际覆盖哪些文件和规则                                   | 7.6  | [正文](../content/guidance/verification.md#v06)                          |
| `verification.md:L5`    | 只读审查怎样核对暂存版与会写文件的工具                       | 7.6  | [正文](../content/guidance/verification.md#v05)                          |
| `verification.md:L5`    | 目标版本没有对应诊断时如何标明缺口                           | 7.6  | [正文](../content/guidance/verification.md#v05)                          |
| `verification.md:L7`    | 通过调用或渲染路径定位真实维护成本                           | 7.6  | [正文](../content/guidance/verification.md#沿调用或渲染路径核实发现)     |
| `verification.md:L7`    | 相似代码是否有业务例外                                       | 7.6  | [正文](../content/guidance/verification.md#沿调用或渲染路径核实发现)     |
| `verification.md:L9`    | 区分违规、条件性建议和证据不足                               | 7.6  | [正文](../content/guidance/verification.md#划定报告范围并复核修正)       |
| `verification.md:L9`    | 只读审查与获准修正的交付边界                                 | 7.6  | [正文](../content/guidance/verification.md#划定报告范围并复核修正)       |
| `verification.md:L9`    | 功能用例通过率由外部项目验收                                 | 7.6  | 外部流程（见本行说明）                                                   |
| `verification.md:L11`   | 逐片汇总已审、未审与未知覆盖                                 | 7.6  | [正文](../content/guidance/verification.md#划定报告范围并复核修正)       |
| `verification.md:L11`   | 跟踪已修、未修和有理由未采纳的发现                           | 7.6  | [正文](../content/guidance/verification.md#划定报告范围并复核修正)       |

按本表的编号和行号查[工程决定明细](experiment-coverage.md#决定明细)。同一决定可以在多个项目中出现，核实范围见[完整项目源码验收](experiment-suite/README.md)。
