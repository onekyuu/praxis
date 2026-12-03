# Python

## 适用范围与版本

本专项补充通用接口、数据错误边界及验证要求。来源于 2026-11-30 核对的 Python 3.13 文档及 PEP 8；具体目标以 `pyproject.toml` 的 `requires-python`、锁文件、解释器／CI 版本和类型、格式检查配置为准，不把 3.13 示例当成所有 Python 版本都支持。风格按项目覆盖，资源和语言语义仍须成立。

## 命名、模块与导入

### PY01

**默认值：命名表达 Python 约定。** 函数、变量使用 `snake_case`，模块简短小写，类用 `CapWords`，常量用大写下划线。依据为 [PEP 8 命名约定](https://peps.python.org/pep-0008/#naming-conventions)，是风格指南而非语法要求。检查目标包既有公开 API、调用方与 lint 命名规则；保留兼容接口名称，外部 `userId` 等协议字段在边界映射到内部名称，不破坏序列化协议。项目已有风格优先，不顺带重命名无关代码。

### PY02

**默认值：格式和导入以有效配置为准。** 查看 `pyproject.toml`、`ruff.toml`、`setup.cfg` 等实际启用配置、目录覆盖及现有命令；没有约定再参考 [PEP 8](https://peps.python.org/pep-0008/#imports) 的缩进、布局和导入建议。新增依赖优先显式导入，遵守包公开入口，不无理由从内部路径取实现。受控再导出或项目测试惯例可以例外，但应能追到名称来源与 `__all__`。PEP 8 不是覆盖项目 formatter 的许可，检查范围限于本次改动。

### 模块职责与初始化

**条件性：把定义与启动动作分开。** 按业务职责组织，固定导出字段和行转换等私有辅助逻辑放在使用它的功能附近；可独立使用或有独立变化原因时再拆。模块加载默认只保留定义与静态配置，把读环境配置、连接服务等放明确入口，避免 import 触发意外 I/O。[Python 模块文档](https://docs.python.org/3.13/tutorial/modules.html)说明模块顶层代码在导入时执行；组织策略是 Praxis 建议。检查 import 链、顶层调用、CLI／服务启动函数；有意注册插件等导入行为可保留，但须有项目契约、可预测失败及明确所有者。

### Python 文件的默认落点

先识别交付形式和入口，核对打包配置、导入路径、测试发现及框架版本。框架加载规则和已有项目布局优先。下表为缺少约定时的 Praxis 默认示例，目录按实际需要建立。

| 代码职责              | 默认落点示例                                                                 | 适用条件与例外                                                                                                                                                     |
| --------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 仓库维护脚本          | `scripts/export_report.py`                                                   | 脚本直接运行且职责单一时保留单文件。若应用也要导入其中的业务逻辑，将共同实现放进所属包，脚本保留命令入口。                                                         |
| 可安装的库或 CLI      | 根目录 `pyproject.toml`、`src/<包名>/`、`tests/test_export.py`               | 新包优先用 src 布局并测试安装后的导入路径。已有平铺包或包内测试可沿用。支持 `python -m <包名>` 时用包内 `__main__.py` 调用入口。安装为命令时按项目的脚本入口配置。 |
| Django 项目和业务 app | 项目包的 `settings.py`、根 `urls.py`，业务 app 的 `models.py`、`migrations/` | 项目配置和路由装配归项目包。模型及其迁移归已注册的业务 app。已有拆分的 settings 或 models 包继续沿用。                                                             |
| FastAPI 多模块服务    | `app/main.py` 创建应用并挂载路由，`app/routers/schedules.py` 定义行程路由    | 单入口的小服务可维持单模块。独立的业务规则放在负责该能力的业务模块。已有按业务分包的服务可在该包内定义 router，由应用入口注册。                                    |

例如，仓库维护命令、可导入的报表编码和 HTTP 下载端点可以共用编码实现。分别从脚本调用、包导入及路由注册核实归属。布局和入口依据见 [PyPA 的 src 与平铺布局比较](https://packaging.python.org/en/latest/discussions/src-layout-vs-flat-layout/)、[pytest 测试布局](https://docs.pytest.org/en/stable/explanation/goodpractices.html)、[Python 包入口](https://docs.python.org/3/library/__main__.html#main-py-in-python-packages)、[Django 项目与 app](https://docs.djangoproject.com/en/stable/intro/tutorial01/) 和 [FastAPI 多文件应用](https://fastapi.tiangolo.com/tutorial/bigger-applications/)。

## 数据与控制流

### PY05

**条件性：同流程的差异用数据表达。** 多个分支仅输入不同、操作和失败策略相同，可先选择具名配置再共用处理；操作、顺序或异常处理不同则保留分支。核对每条分支的输出、副作用和失败契约，不能仅因外观相近合并。固定配置就近放在语义所有者处，需要扩展行为时检查实际入口是否消费新增配置。本条是 Praxis 的工程判断，不是 Python 强制数据驱动；稳定记录类型另见[稳定记录与边界转换](#稳定记录与边界转换)。

### 稳定记录与边界转换

**条件性。** 多处依赖同组字符串键且字段稳定时，优先项目已有领域类型，或使用标准库 `dataclass`；局部小字典与协议原始对象可以保持字典。`dataclasses` 从 Python 3.7 可用，[3.13 文档](https://docs.python.org/3.13/library/dataclasses.html)说明生成方法而非运行时字段类型校验。检查键的读写方、类型所有者、序列化边界和构造入口；外部输入先实际校验再转内部类型。Praxis 不要求所有字典改类；项目 schema 或模型库已有契约时复用，不叠加重复模型。

### PY06

**默认值：简单转换用推导式。** 例如 `[user.name for user in users if user.active]`；多层遍历、复杂分支、记录失败或副作用时用显式循环，让顺序与异常位置可见。[Python 推导式文档](https://docs.python.org/3.13/tutorial/datastructures.html#list-comprehensions)支持其语义，复杂度阈值是 Praxis 判断。检查迭代输入、顺序、过滤与失败处理，项目约定或可读的简单嵌套可例外；不要为了行数压缩改变惰性／急切求值或重复执行副作用。

## 资源、错误与验证

### PY03

**条件性：用资源支持的上下文管理器。** 文件、连接、锁或异步会话支持协议时用 `with`／`async with`；否则按库契约用 `try/finally` 释放，不能假定所有连接上下文都会关闭连接（有些只管理事务）。[Python 3.13 with 语义](https://docs.python.org/3.13/reference/compound_stmts.html#the-with-statement)保证成功进入后的退出调用，具体关闭／提交／回滚由资源实现决定。检查资源创建者、`__exit__`／`__aexit__` 或库文档、返回值是否抑制异常，以及正常、失败、取消路径。`__enter__` 自身失败的清理由实现负责，不能误称外层 `with` 必定调用它的 `__exit__`。

走读读取文件并解析：`with open(path) as stream:` 内解析失败也须关闭流；将文件对象传给下游后确认不在退出后继续延迟读取。异步会话在取消时检查清理代码能否完成且取消继续传播，依据为 [asyncio 取消文档](https://docs.python.org/3.13/library/asyncio-task.html#task-cancellation)。使用已有检查从调用入口核对成功、解析失败、取消后的资源状态；未执行的路径只报告源码依据。异常捕获和转换另见[异常范围与原因](#异常范围与原因)。

### 异常范围与原因

**条件性。** `try` 只包需要处理的操作，`except` 只列当前层能恢复、转换或报告的异常；调用方需要业务失败时转换为约定异常并用 `raise ... from exc` 保留原因。意外异常沿项目路径传播，不吞掉异常返回伪成功。依据为 [Python try 语义](https://docs.python.org/3.13/reference/compound_stmts.html#the-try-statement)及 [PEP 8 编程建议](https://peps.python.org/pep-0008/#programming-recommendations)；映射哪些业务错误是项目契约。检查 `try` 范围、每个 `except` 的实际来源、最终调用方与 `__cause__`，区分“没有记录”与“操作失败”。责任边界统一报告可捕获较广异常，但应保留失败并不吞取消／退出信号。

### PY04

**正确性：可变值按真实生命周期初始化。** 每次调用需要独立列表／字典时，在函数内创建，例如参数默认 `None` 再初始化；共享缓存有意跨调用存活时可以共享，但必须明确所有者和并发契约。依据为 [Python 默认参数](https://docs.python.org/3.13/tutorial/controlflow.html#default-argument-values)的一次求值语义。数据类字段用 `field(default_factory=list)` 等工厂得到实例独有值，依据为 [dataclasses](https://docs.python.org/3.13/library/dataclasses.html)。检查函数默认对象、构造路径；修改首次调用／实例中的列表，再确认第二次仍有独立初值。导入副作用见[模块职责与初始化](#模块职责与初始化)，异步阻塞及边界校验见[异步阻塞与输入校验](#异步阻塞与输入校验)，均不能由类型标注证明安全。

### 异步阻塞与输入校验

**正确性。** Python 类型提示不做运行时校验，见 [typing](https://docs.python.org/3.13/library/typing.html)；追踪网络／文件值进入模型前的实际字段、范围检查，不能仅加注解。异步函数中的同步 I/O 仍会阻塞事件循环，按项目框架使用异步库或合适的执行器，检查直接调用链、资源线程约束及取消时剩余工作归属。[asyncio](https://docs.python.org/3.13/library/asyncio-task.html#running-in-threads)提供 `to_thread`（3.9+），它不自动终止底层线程工作；老版本或不允许线程的库应选择对应方案。纯内存短计算可以直接执行，不机械把每次调用移入线程。

## 按改动检查

**正确性：由入口证明受影响决定。** 改共用流程核对所有受影响分支结果，配置可扩展时核对新增配置被入口消费；改异常核对最终差异的捕获范围、异常类型及失败结果；改可变默认值核对两次调用／实例相互独立。资源改动使用 PY03 的正常、失败与取消路径。依据为本页语言机制和 Praxis 证据要求，采用目标解释器与项目现有测试、类型、运行检查，记录真实覆盖和未验证项；无关全仓检查不自动成为本改动的要求。
