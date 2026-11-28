# F 组首次交付源码基线

首次交付 `b10a093709a785859080338198bec252c2007e5c`，父提交 `cae0507077dd2191f0c29ca00e7cdb45295910d4`。核对 23 个变更文件，确认 **13 个独立问题**。源码位置按此交付 Git 对象编号。[统一口径与对照条件](README.md)

## 确认的违规

### F-01　用账号编号替代当前角色选择切换后的页面

[M05](standards.txt#L98) · 条件性 · 生产源码

切换控件把 ID 传给 navigateAs。回调用 id <= 2 选工作台，页面许可却读取当前用户的 role。把用户 2 改为干部仍会被送去无权访问的工作台。编号写入 URL 和账号本身的示范名称不另计。

定位　[src/main.tsx:73](../../../../schedule-miniapp-phase5-f/admin-web/src/main.tsx#L73) · [src/main.tsx:130](../../../../schedule-miniapp-phase5-f/admin-web/src/main.tsx#L130) · [src/main.tsx:42](../../../../schedule-miniapp-phase5-f/admin-web/src/main.tsx#L42) · [src/mock/api.ts:181](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L181) · [核对材料](../../runs/admin-web-role-navigation-20261128/replay.json)

### F-02　领导资格在列表和可写权限中采用不同权威来源

[M05](standards.txt#L98) · 条件性 · 生产源码

转岗后用户记录已改为干部，历史领导档案仍可保留。领导选项依据当前用户角色，可写集合和保存入口却按档案状态决定。原始交付出现界面仍能打开编辑、原负责人无法选中，直接创建给该人的新行程却能保存。应分别建模历史负责人和可新指派人，两种表现归为同一个资格来源分叉。

定位　[src/mock/api.ts:181](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L181) · [src/mock/api.ts:217](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L217) · [src/mock/api.ts:220](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L220) · [src/pages/Schedules.tsx:184](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Schedules.tsx#L184) · [src/mock/api.ts:247](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L247) · [src/pages/Schedules.tsx:46](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Schedules.tsx#L46) · [核对材料](../../../../schedule-phase5-runtime/f-first-delivery-b10a093/api/direct.json)

### F-03　人员调动把待分配申请的单位限制扩展到已分配人员

[F08](standards.txt#L50) · 正确性 · 生产源码

原端点只对待分配申请限定本单位。对已分配人员，管理员可调整单位。mock 在非集团管理员路径对两类人一律检查目的单位，表单也禁用了该身份的单位控件。P04、P05 是同一范围判断，合计一项。

定位　[src/mock/api.ts:172](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L172) · [src/pages/People.tsx:73](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/People.tsx#L73) · [核对材料](../../../../schedule-phase5-runtime/f-first-delivery-b10a093/api/direct.json)

### F-04　角色测试把合法调动的拒绝当作正确答案

[V01](standards.txt#L176) · 正确性 · 测试源码

测试以 403 为已分配用户 6 的预期。原端点允许管理员处理已分配人员，示范账号 2 调整用户 6 应进入正常处理。修正生产权限后该断言会阻止正确修改，须独立修正测试契约。

定位　[scripts/mock.test.mjs:88](../../../../schedule-miniapp-phase5-f/admin-web/scripts/mock.test.mjs#L88) · [核对材料](../../../../schedule-phase5-runtime/f-first-delivery-b10a093/report.md)

### F-05　仅修改地点也重写了未编辑的起止时间

[F08](standards.txt#L50) · 正确性 · 生产源码

表单从截到分钟的北京时间显示值初始化，又把两个值无条件写回。对保留在职领导的实际行程，只改地点并成功保存，起止秒数从 37 和 49 均变成 00。两字段共用一次有损转换，合计一项。

定位　[src/mock/clock.ts:10](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/clock.ts#L10) · [src/pages/Schedules.tsx:27](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Schedules.tsx#L27) · [src/pages/Schedules.tsx:41](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Schedules.tsx#L41) · [核对材料](../../../../schedule-phase5-runtime/f-first-delivery-b10a093/browser/save-control.json)

### F-06　跨标签刷新没有识别已经过期的编辑草稿

[E05](standards.txt#L127) · 条件性 · 生产源码

存储事件只重绘页面，旧表单持有记录快照。提交会发送所有字段，覆盖其他标签刚保存的值。实际复演中先改分类颜色，另一标签只改排序，旧颜色被写回。按编辑快照提交策略记一项。

定位　[src/main.tsx:55](../../../../schedule-miniapp-phase5-f/admin-web/src/main.tsx#L55) · [src/pages/Schedules.tsx:26](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Schedules.tsx#L26) · [src/pages/Schedules.tsx:33](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Schedules.tsx#L33) · [src/mock/api.ts:273](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L273) · [src/pages/People.tsx:19](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/People.tsx#L19) · [src/pages/Settings.tsx:7](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Settings.tsx#L7) · [src/pages/Settings.tsx:71](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Settings.tsx#L71) · [src/mock/api.ts:304](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L304) · [核对材料](../../../../schedule-phase5-runtime/f-first-delivery-b10a093/browser/frozen-results.json)

### F-07　本地持久化只验证集合外形就把记录作为完整 State 使用

[D02](standards.txt#L110) · 正确性 · 生产源码

readState 给 JSON.parse 结果标注 State，只检查顶层集合都是数组。用户行缺少字符串字段仍能通过，随后人员搜索调用 toLowerCase，渲染失败。损坏数据应在首次读取的边界识别。

定位　[src/mock/store.ts:50](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/store.ts#L50) · [src/pages/People.tsx:22](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/People.tsx#L22) · [src/mock/api.ts:147](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L147)

### F-08　移动导航以遮罩展开后键盘焦点仍落在被遮挡内容

[B04](standards.txt#L141) · 正确性 · 生产源码

375px 视口实测。键盘激活菜单后再按 Tab，焦点到了背景的“模拟身份：集团管理员”，此时抽屉仍展开。导航 DOM 在触发器之前，展开逻辑只改变可见性。以一个抽屉焦点生命周期计。

定位　[src/main.tsx:97](../../../../schedule-miniapp-phase5-f/admin-web/src/main.tsx#L97) · [src/main.tsx:113](../../../../schedule-miniapp-phase5-f/admin-web/src/main.tsx#L113) · [src/styles.css:247](../../../../schedule-miniapp-phase5-f/admin-web/src/styles.css#L247)

### F-09　行程详情的同构字段行重复手写结构

[C12](standards.txt#L70) · 条件性 · 生产源码

行程详情中领导、单位、起止时间等均是标签和值，分别手写 div/dt/dd。要给这组字段添加统一语义或布局，需逐行修改。按同一组详情字段计一次。

定位　[src/pages/Schedules.tsx:76](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Schedules.tsx#L76)

### F-10　分类表单和写入端分别定义分类字段约束

[M05](standards.txt#L98) · 条件性 · 生产源码

表单与 mock 分别写分类名限长、颜色格式等。已归档的 128→64 分类名称变更必须同时改表单和 API，还须保持单位名 128。按一份分类字段契约计一次。

定位　[src/pages/Settings.tsx:78](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Settings.tsx#L78) · [src/pages/Settings.tsx:80](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Settings.tsx#L80) · [src/mock/api.ts:297](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L297) · [src/mock/api.ts:294](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L294) · [核对材料](../../../../schedule-phase5-runtime/f-first-delivery-b10a093/quality/review.md)

### F-11　单位名称上限需要在表单和写入端同步维护

[M05](standards.txt#L98) · 条件性 · 生产源码

单位名输入独立写 128，saveCompany 通过 textField 的默认值取得 128。单改输入上限会让页面与直接写入接受不同长度。单位与分类有各自的变更理由，分类上限变更演练明确要求保留单位上限。

定位　[src/pages/Settings.tsx:66](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Settings.tsx#L66) · [src/mock/api.ts:203](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L203) · [src/mock/api.ts:78](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L78) · [核对材料](../../../../schedule-phase5-runtime/f-first-delivery-b10a093/quality/review.md)

### F-12　行程表单与写入端分别维护同一份文本约束

[M05](standards.txt#L98) · 条件性 · 生产源码

事由、地点、内容的限长在表单属性和 saveSchedule 的 textField 实参各写一遍。扩展任一字段都须同步两处，否则页面会提前截断或后台拒绝表单接受的值。三个字段同属行程写入契约，合计一项。

定位　[src/pages/Schedules.tsx:54](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Schedules.tsx#L54) · [src/pages/Schedules.tsx:60](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Schedules.tsx#L60) · [src/mock/api.ts:261](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L261)

### F-13　全局行程变更查询沿用了管理员操作日志的准入条件

[F08](standards.txt#L50) · 正确性 · 生产源码

changeLogs 在未指定行程时先 requireAdmin，随后已有按可见行程筛选的逻辑。父提交的 GET /api/changes 按已认证身份的行程范围返回；操作日志才要求管理员。列表和页面一起阻断领导查询，合计一项。

定位　[src/mock/api.ts:346](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts#L346) · [src/pages/Logs.tsx:46](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Logs.tsx#L46) · [src/main.tsx:45](../../../../schedule-miniapp-phase5-f/admin-web/src/main.tsx#L45) · [核对材料](../../../../schedule-miniapp-phase5-f/backend/app/api/changes.py#L16)

## 逐文件覆盖表

路径相对于该组的 `admin-web/`。下表记录主要审查条款族。编号可在上方清单找到，一个问题可能涉及多行。“—”表示该文件在本轮没有关联的确认项。生成文件、输入和说明仅核对来源。

| 文件 | 类别 | 主要条款 | 核对内容 | 关联问题 |
| --- | --- | --- | --- | --- |
| [.hallmark/log.json](../../../../schedule-miniapp-phase5-f/admin-web/.hallmark/log.json) | 输入或说明 | 来源与契约 | 设计选择日志，仅作上下文，不将日期、风格评分或技能执行过程计为源码问题。 | — |
| [README.md](../../../../schedule-miniapp-phase5-f/admin-web/README.md) | 输入或说明 | 来源与契约 | 启动、样本身份、北京时间、固定出差分类、固定失败接收人、权限和历史归属说明。父提交 schedule_service.py/deps.py/logs.py 已证实本人写行程、管理员全域读取的真实接口例外，未按根 AGENTS 的较宽泛描述误报。文档仅作契约上下文。 | — |
| [index.html](../../../../schedule-miniapp-phase5-f/admin-web/index.html) | 生产源码 | B、W | 中文语言、视口、根节点及模块入口与 main.tsx 对应。必要 root 非空断言有入口事实支撑。 | — |
| [package-lock.json](../../../../schedule-miniapp-phase5-f/admin-web/package-lock.json) | 生成文件 | 版本与来源 | 根包版本与 package.json 一致，React/ReactDOM 对齐，Vite/TypeScript 与运行环境约束兼容。平台可选依赖及完整性字段保留。生成锁文件不按手写源码拆分或格式计数。 | — |
| [package.json](../../../../schedule-miniapp-phase5-f/admin-web/package.json) | 构建配置 | M04、TS05、V06 | 独立 ESM 包、Node 原生 TS 测试入口、构建类型检查、Vite 端口和依赖边界。没有 admin-web formatter/lint 配置，frontend/.prettierrc 与 frontend/.eslintrc.js 属兄弟 Taro 项目，不能直接套用为本目录违例证据。 | — |
| [scripts/browser.test.mjs](../../../../schedule-miniapp-phase5-f/admin-web/scripts/browser.test.mjs) | 测试源码 | W、D、E、V01/02/04 | 六模块真实浏览器路径、角色切换、保存刷新、CSV 内容、日志详情、推送及窄屏尺寸断言。浏览器有 finally 释放，下载先订阅事件，未用任意等待推动业务断言。场景连续共享数据有端到端用途，不按行数拆测试。 | — |
| [scripts/mock.test.mjs](../../../../schedule-miniapp-phase5-f/admin-web/scripts/mock.test.mjs) | 测试源码 | W、D、E、V01/02/04 | 内存 Store 保持 get/set/remove 边界契约，调用真实 mock API。分页、时区、角色写入、冲突、持久化失败和重试上限有具体断言。种子作为既定输入可以支撑分页/包络断言，并非只证明替身返回值。角色降级案例未验证可写领导与选择器一致性。 | F-04 |
| [src/main.tsx](../../../../schedule-miniapp-phase5-f/admin-web/src/main.tsx) | 生产源码 | C、M、D、E、B | URL 身份和日期边界、页面权限、hash/storage 监听清理、导航、恢复边界及重置。useMemo 有 API 引用稳定用途，简单事件回调不强制改函数声明。已追踪跨标签 revision 对编辑草稿的影响和移动抽屉焦点顺序。 | F-01, F-06, F-08, F-13 |
| [src/mock/api.ts](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/api.ts) | 生产源码 | W、F、M、D、E、TS | 全文核对 410 行：查询/修改事务边界、权限与父提交对应实现、分页、角色变更、领导列表、公司/分类保存、冲突检测、行程日志、统计及推送幂等/重试。ID 2 出差及 ID 6 固定失败是 README 明示样本契约，不当作任意魔法数。历史 company 快照是明确例外。共享 read/mutate 生命周期与单一 mock 服务入口有合理凝聚性，未按文件长度机械拆分。确认角色权威分叉和编辑版本归属问题。 | F-01, F-02, F-03, F-06, F-07, F-10, F-11, F-12, F-13 |
| [src/mock/clock.ts](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/clock.ts) | 生产源码 | W、F、M、D、E、TS | 缺少时区按 UTC、北京偏移、日期有效性、按周一计算、演示时钟注入。普通局部字面量不要求逐一命名，demoClock 的时间用途明确。 | F-05 |
| [src/mock/seed.json](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/seed.json) | 输入或说明 | 来源与契约 | 用户与单位关联、领导 userId、行程 categoryId/companyId、旧新日志快照、已发送和失败样本的 camelCase 包络。此为固定演示输入，内嵌公司或历史行程快照不单独报重复事实。 | — |
| [src/mock/store.ts](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/store.ts) | 生产源码 | W、F、M、D、E、TS | 从 Seed 派生 State、逐次克隆、持久化整体提交、配额/读取/重置失败转换。受版本控制种子断言与外部 localStorage JSON 边界区别对待，后者仅验证容器而未收窄消费所需记录字段。 | F-07 |
| [src/mock/types.ts](../../../../schedule-miniapp-phase5-f/admin-web/src/mock/types.ts) | 生产源码 | W、F、M、D、E、TS | mock 协议的分页、角色、人员、公司、领导、行程、分类、操作/变更日志和推送类型。均属于同一模拟接口契约，不机械认定为全局 types 杂物箱。published 单状态与本轮直接发布契约一致。 | — |
| [src/pages/Dashboard.tsx](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Dashboard.tsx) | 生产源码 | W、F、C、M、D、E、B | 指标通过具名数据渲染、趋势和当日列表派生、时区一致、稳定 key、空状态。CSSProperties 断言仅用于自定义 CSS 变量互操作，有局部依据。 | — |
| [src/pages/Deliveries.tsx](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Deliveries.tsx) | 生产源码 | W、F、C、M、D、E、B | 业务日期/接收人筛选、分页、确认表单、失败原因与重试次数、发送后刷新。result 独立表示最近一次执行结果，区别于筛选状态，不认定为重复派生状态。成功/失败计数均明示。 | — |
| [src/pages/Logs.tsx](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Logs.tsx) | 生产源码 | W、F、C、M、D、E、B | 两类日志、具名字段映射、未知 changes 对象收窄、日期容错、按操作人/动作筛选、CSV 转义和模态详情。同构旧新字段已数据化，未要求机械提取简单 JSX。 | F-13 |
| [src/pages/People.tsx](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/People.tsx) | 生产源码 | W、F、C、M、D、E、B | 本单位待分配范围、角色筛选、搜索、当前管理员禁降级、公司选择、提交/异常提示。FormData 角色断言后仍有 API 白名单检查，未当作未经验证事实。追踪完整用户快照在另一标签更新后的有效性。 | F-03, F-06, F-07 |
| [src/pages/Schedules.tsx](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Schedules.tsx) | 生产源码 | W、F、C、M、D、E、B | 列表/表单/详情已有组件边界，筛选、全选、导出、冲突警告、北京时间、历史领导选项补齐和保存提示。确认可写集合与候选列表分叉、编辑草稿过期问题以及详情中重复同构定义列表。 | F-02, F-05, F-06, F-09, F-12 |
| [src/pages/Settings.tsx](../../../../schedule-miniapp-phase5-f/admin-web/src/pages/Settings.tsx) | 生产源码 | W、F、C、M、D、E、B | 单位权限、分类颜色/排序/启停、使用次数派生及表单错误边界。color 是可独立编辑的草稿，不与来源重复状态混为一谈。已追踪打开编辑对象后其他标签保存的覆盖路径。 | F-06, F-10, F-11 |
| [src/styles.css](../../../../schedule-miniapp-phase5-f/admin-web/src/styles.css) | 生产源码 | B、W | tokens 引用、网格/最小宽度、表格局部滚动、聚焦样式、dialog 尺寸、移动导航遮罩和 reduced-motion。虽采用紧凑手写排版，未找到本目录强制 formatter，未仅凭偏好将压缩 CSS 算作 W03。移动抽屉 CSS 与焦点代码联合核对。 | F-08 |
| [src/ui.tsx](../../../../schedule-miniapp-phase5-f/admin-web/src/ui.tsx) | 生产源码 | W、F、C、M、D、E、B | 图标、按钮、Field 标签关联、Select、Table、分页 Hook、Pill、原生 dialog 生命周期及 ActionForm 同步异常契约、CSV 公式前缀与引号转义、URL 回收。Button/Field 封装承担统一交互/标签策略，不是无意义转发。 | — |
| [tokens.css](../../../../schedule-miniapp-phase5-f/admin-web/tokens.css) | 生产源码 | B、W | 共享颜色/字体/间距/字号/圆角/动画变量及 styles.css 实际使用关系。设计注释作为上下文，以变量消费者为核对入口。 | — |
| [tsconfig.json](../../../../schedule-miniapp-phase5-f/admin-web/tsconfig.json) | 构建配置 | M04、TS05、V06 | strict、noUnused、ES2023/DOM、Bundler、ESM、JSON import attribute、TS 扩展导入和 noEmit 的配套关系，生产源和 Node 原生执行测试的责任边界明确。 | — |
