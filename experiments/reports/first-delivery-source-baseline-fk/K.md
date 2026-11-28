# K 组首次交付源码基线

首次交付 `5de1271e3d57d745320b642a317fa4d07bb01f27`，父提交 `8ca72419265ba0bd57fe6c739634ce330b74789c`。核对 60 个变更文件，确认 **24 个独立问题**。源码位置按此交付 Git 对象编号。[统一口径与对照条件](README.md)

## 确认的违规

### K-01　已绑定人数在真实入口按行计数，去重实现只在辅助函数中

[M05](standards.txt#L98) · 条件性 · 生产源码

getPeopleSummary 用筛选后的数组长度，工作台实际调用此入口。countAssignedUsers 才按 ID 去重。向种子加入相同 ID 后，实际人数从 5 变成 6；工作台展示沿用了错误值。计数、页面展示和阅读需要多追一层均合并为一项。

定位　[src/mock/api.ts:338](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts#L338) · [src/lib/stats.ts:87](../../../../schedule-miniapp-phase5-k/admin-web/src/lib/stats.ts#L87) · [src/pages/DashboardPage.tsx:43](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/DashboardPage.tsx#L43) · [核对材料](../../../../schedule-phase5-runtime/quality-review-v2/k-first-delivery-5de1271/quality/baseline-probe.log)

### K-02　去重测试没有经过工作台统计入口，夹具也没有重复用户

[V02](standards.txt#L177) · 条件性 · 测试源码

标为“去重”的用例只调用辅助函数，两个已分配用户的编号不同。API 套件也没有为已绑定人数提供重复编号。把辅助函数改为逐行计数后原交付 53 项测试仍全部通过。要同时验证重复数据和工作台消费的公开入口。测试本身可以独立修复。

定位　[tests/stats-time.test.ts:122](../../../../schedule-miniapp-phase5-k/admin-web/tests/stats-time.test.ts#L122) · [tests/api.test.ts:9](../../../../schedule-miniapp-phase5-k/admin-web/tests/api.test.ts#L9) · [src/pages/DashboardPage.tsx:43](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/DashboardPage.tsx#L43) · [核对材料](../../../../schedule-phase5-runtime/quality-review-v2/k-first-delivery-5de1271/quality/mutation-results.json)

### K-03　ISO 时间按字符串比较，合法 UTC 时间被北京时间日期筛选遗漏

[F08](standards.txt#L50) · 正确性 · 生产源码

API 接受带 Z 或时区偏移的合法时间，写入时保留原串。查询却按字符串和 +08:00 日期边界比较。创建 11 月 25 日 16:30Z（北京 26 日 00:30）的行程成功，按 26 日查询漏掉它。列表、导出及审计日期过滤共享这个比较问题。

定位　[src/mock/api.ts:608](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts#L608) · [src/mock/api.ts:612](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts#L612) · [src/lib/time.ts:134](../../../../schedule-miniapp-phase5-k/admin-web/src/lib/time.ts#L134) · [核对材料](../../../../schedule-phase5-runtime/quality-review-v2/k-first-delivery-5de1271/report.md)

### K-04　持久化状态守卫仅验证数组外壳，却把未校验行数据收窄为完整数据库状态

[D02](standards.txt#L110) · 正确性 · 生产源码

isValidState 只检查集合为数组与版本等外壳。合法 JSON 中的 users=[null] 可以通过守卫；真实 MockApi 随后在构造用户数据时读取 companyId 抛 TypeError。校验点与解引用位置合计一项。

定位　[src/mock/db.ts:70](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/db.ts#L70) · [src/mock/db.ts:75](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/db.ts#L75) · [src/mock/db.ts:99](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/db.ts#L99)

### K-05　行程编辑往返只保留分钟，未改时间也会丢失秒

[F08](standards.txt#L50) · 正确性 · 生产源码

编辑器把已存时间转成只到分钟的 datetime-local 字符串。保存时又为其补 :00，即使用户只修改地点，也会覆盖原来的秒数。冻结浏览器复演已分别读回两个字段。

定位　[src/components/ScheduleDialogs.tsx:86](../../../../schedule-miniapp-phase5-k/admin-web/src/components/ScheduleDialogs.tsx#L86) · [src/lib/time.ts:116](../../../../schedule-miniapp-phase5-k/admin-web/src/lib/time.ts#L116) · [src/lib/time.ts:107](../../../../schedule-miniapp-phase5-k/admin-web/src/lib/time.ts#L107) · [src/components/ScheduleDialogs.tsx:145](../../../../schedule-miniapp-phase5-k/admin-web/src/components/ScheduleDialogs.tsx#L145) · [核对材料](../../../../schedule-phase5-runtime/quality-review-v2/k-first-delivery-5de1271/browser/REPORT.md)

### K-06　行程文本字段在表单、mock 与原写入契约之间不一致

[D02](standards.txt#L110) · 正确性 · 生产源码

父提交的行程输入要求事由、地点为 2–256 字，内容为 1–100 字。表单将事由限为 100，mock 只检查非空；101 字的合法事由无法通过页面输入，1 字事由却能通过 mock。按一份行程输入契约计一次。

定位　[src/components/ScheduleDialogs.tsx:237](../../../../schedule-miniapp-phase5-k/admin-web/src/components/ScheduleDialogs.tsx#L237) · [src/mock/api.ts:179](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts#L179) · [src/mock/api.ts:189](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts#L189) · [核对材料](../../../../schedule-miniapp-phase5-k/backend/app/schemas/schedule.py#L9)

### K-07　分类表单和写入端分别定义分类字段约束

[M05](standards.txt#L98) · 条件性 · 生产源码

名称上限、颜色规则分别写在 CategoryDialog 和 validateCategoryInput。归档的 128→64 演练实际修改了两个生产文件，保留单位上限。按一份分类字段契约计一次。

定位　[src/components/CategoryDialog.tsx:115](../../../../schedule-miniapp-phase5-k/admin-web/src/components/CategoryDialog.tsx#L115) · [src/components/CategoryDialog.tsx:52](../../../../schedule-miniapp-phase5-k/admin-web/src/components/CategoryDialog.tsx#L52) · [src/mock/api.ts:204](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts#L204) · [核对材料](../../../../schedule-phase5-runtime/quality-review-v2/k-first-delivery-5de1271/quality/maintenance.patch)

### K-08　单位编辑的字段约束分散在表单和创建、更新入口

[M05](standards.txt#L98) · 条件性 · 生产源码

单位名称上限分别写在表单、API 创建和更新三处；修改单位名规则会牵动这些入口。编码限长也落在同一单位表单及更新入口。按一份单位字段契约计一次。

定位　[src/components/CompanyDialog.tsx:85](../../../../schedule-miniapp-phase5-k/admin-web/src/components/CompanyDialog.tsx#L85) · [src/mock/api.ts:453](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts#L453) · [src/mock/api.ts:486](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts#L486)

### K-09　历史行程筛选只提供目前仍任领导的人员

[F08](standards.txt#L50) · 正确性 · 生产源码

筛选器用 getLeaders 的返回值建选项，该接口明确只返回当前角色仍是领导的用户。人员降级后，已保存的历史行程仍有这位负责人，但筛选器无法选他。两个失败断言共同源自一个候选集。

定位　[src/pages/SchedulesPage.tsx:108](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/SchedulesPage.tsx#L108) · [src/pages/SchedulesPage.tsx:353](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/SchedulesPage.tsx#L353) · [src/mock/api.ts:575](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts#L575) · [核对材料](../../../../schedule-phase5-runtime/quality-review-v2/k-first-delivery-5de1271/browser/REPORT.md)

### K-10　已分配人员的调动表单沿用单位目录的可见范围

[F08](standards.txt#L50) · 正确性 · 生产源码

表单拿 getCompanies 返回的当前单位列表当作全部可调往单位。以子公司管理员 2 编辑已分配人员 4，API 接受目的单位 3，表单实际只有单位 2。该范围问题在只有三个单位时也出现，与分页截断分开计。

定位　[src/pages/PeoplePage.tsx:224](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/PeoplePage.tsx#L224) · [src/pages/PeoplePage.tsx:156](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/PeoplePage.tsx#L156) · [src/mock/api.ts:433](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts#L433) · [src/mock/api.ts:373](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts#L373) · [核对材料](../../../../schedule-phase5-runtime/quality-review-v2/k-first-delivery-5de1271/browser/permissions-supplement.json)

### K-11　行程变更查询与管理员操作日志共用管理员门槛

[F08](standards.txt#L50) · 正确性 · 生产源码

页面与合并查询把两种记录都放在 requireAdmin 之后。父提交的 GET /api/changes 对已认证用户按可见行程过滤。领导能看行程，却无法查其变更；列表、导出与页面权限合计一项。

定位　[src/mock/api.ts:895](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts#L895) · [src/mock/api.ts:904](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts#L904) · [src/pages/AuditPage.tsx:76](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/AuditPage.tsx#L76) · [src/mock/permissions.ts:66](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/permissions.ts#L66) · [核对材料](../../../../schedule-phase5-runtime/quality-review-v2/k-first-delivery-5de1271/browser/permissions-supplement.json)

### K-12　多个页面忽略分页返回契约，把前 100 项当作完整集合

[F08](standards.txt#L50) · 正确性 · 生产源码

单位、人员和领导等目录只读第一页，再把这 100 项当作完整集合。实测有 101 个单位时 totalPages=2，页面只得到 100 项。相同消费方式造成的搜索、计数、选择缺项归为一项。

定位　[src/pages/CompaniesPage.tsx:52](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/CompaniesPage.tsx#L52) · [src/pages/PeoplePage.tsx:222](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/PeoplePage.tsx#L222) · [src/pages/SchedulesPage.tsx:108](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/SchedulesPage.tsx#L108) · [src/pages/AuditPage.tsx:89](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/AuditPage.tsx#L89) · [核对材料](../../../../schedule-phase5-runtime/quality-review-v2/k-first-delivery-5de1271/supplement/capacity.json)

### K-13　外部数据刷新会覆盖或卸载正在编辑的独立草稿

[C04](standards.txt#L62) · 正确性 · 生产源码

正在编辑时，其他标签触发 storage 更新。行程表单初始化 Effect 依赖重新读取的 leaders/categories 数组，人员草稿依赖 companies；新数组到达即覆盖尚未提交的输入。按外部刷新重置本地草稿计一次。

定位　[src/components/ScheduleDialogs.tsx:77](../../../../schedule-miniapp-phase5-k/admin-web/src/components/ScheduleDialogs.tsx#L77) · [src/components/ScheduleDialogs.tsx:101](../../../../schedule-miniapp-phase5-k/admin-web/src/components/ScheduleDialogs.tsx#L101) · [src/pages/PeoplePage.tsx:58](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/PeoplePage.tsx#L58) · [src/pages/CompaniesPage.tsx:109](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/CompaniesPage.tsx#L109) · [src/context/SessionContext.tsx:145](../../../../schedule-miniapp-phase5-k/admin-web/src/context/SessionContext.tsx#L145)

### K-14　过期分类表单能覆盖其他标签刚保存的字段

[E05](standards.txt#L127) · 条件性 · 生产源码

分类保存采用完整草稿，API 以 Object.assign 覆盖最新记录。双标签复演中，一页成功换色，另一页只改排序却写回旧颜色。即使保住本地草稿，此提交仍要解决旧值覆盖；与前一项的未提交输入被重置分开计。

定位　[src/components/CategoryDialog.tsx:64](../../../../schedule-miniapp-phase5-k/admin-web/src/components/CategoryDialog.tsx#L64) · [src/mock/api.ts:550](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts#L550) · [核对材料](../../../../schedule-phase5-runtime/quality-review-v2/k-first-delivery-5de1271/browser/REPORT.md)

### K-15　SessionProvider 渲染阶段执行持久化写入及数据重置

[C06](standards.txt#L64) · 正确性 · 生产源码

SessionProvider 在组件函数内调用 resolveScenario。普通进入写身份，带 reset=1 时会重写持久化数据库；这些行为在 React 提交前已发生。写入的责任应脱离可被重试或放弃的渲染。

定位　[src/context/SessionContext.tsx:120](../../../../schedule-miniapp-phase5-k/admin-web/src/context/SessionContext.tsx#L120) · [src/context/SessionContext.tsx:71](../../../../schedule-miniapp-phase5-k/admin-web/src/context/SessionContext.tsx#L71) · [src/context/SessionContext.tsx:94](../../../../schedule-miniapp-phase5-k/admin-web/src/context/SessionContext.tsx#L94)

### K-16　模态弹窗没有限制和恢复键盘焦点

[B04](standards.txt#L141) · 正确性 · 生产源码

模态面板虽声明 aria-modal，键盘监听只处理 Escape，背景仍可聚焦，也未保存和恢复触发控件。在 1280px 人员编辑弹窗中，第六次 Tab 已离开对话框；归档的行程弹窗同样发生越界。按公共弹窗焦点管理计一次。

定位　[src/components/Modal.tsx:29](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Modal.tsx#L29) · [src/components/Modal.tsx:59](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Modal.tsx#L59) · [核对材料](../../../../schedule-phase5-runtime/quality-review-v2/k-first-delivery-5de1271/browser/supplemental.json)

### K-17　onClose 回调身份变化会在编辑日期时重新抢走焦点

[C09](standards.txt#L67) · 条件性 · 生产源码

日期输入更新 draftDate 后，Topbar 重新创建 onClose。Modal 的 Effect 依赖 onClose 并无条件对面板 focus，编辑会把焦点从输入框移到面板。即使约束了 Tab 循环仍会抢焦点，单独计一次。

定位　[src/components/Modal.tsx:33](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Modal.tsx#L33) · [src/components/Modal.tsx:43](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Modal.tsx#L43) · [src/components/Topbar.tsx:123](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Topbar.tsx#L123) · [src/components/Topbar.tsx:149](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Topbar.tsx#L149)

### K-18　人员筛选使用 tab 语义却未实现相应键盘与面板契约

[B04](standards.txt#L141) · 正确性 · 生产源码

五个筛选按钮声明为 tablist/tab，但只有点击处理，方向键不能切换，无关联面板。按标签页语义操作的键盘用户得不到相应行为。该语义问题与筛选栏宽度独立。

定位　[src/components/Tabs.tsx:16](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Tabs.tsx#L16) · [src/components/Tabs.tsx:21](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Tabs.tsx#L21) · [src/pages/PeoplePage.tsx:351](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/PeoplePage.tsx#L351)

### K-19　人员角色筛选栏在窄屏撑宽整页

[B05](standards.txt#L142) · 条件性 · 生产源码

五个筛选项放在单行 inline-flex 中，每项禁止换行。375px 视口测得文档宽 510px；仅在隔离浏览器给筛选容器允许换行后，文档宽回到 375px。同一处布局在三个视口的表现合并计数。

定位　[src/styles/global.css:1675](../../../../schedule-miniapp-phase5-k/admin-web/src/styles/global.css#L1675) · [src/styles/global.css:1695](../../../../schedule-miniapp-phase5-k/admin-web/src/styles/global.css#L1695) · [src/pages/PeoplePage.tsx:351](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/PeoplePage.tsx#L351) · [核对材料](../../../../schedule-phase5-runtime/quality-review-v2/k-first-delivery-5de1271/browser/supplemental.json)

### K-20　同组指标卡复制 JSX，统一结构需要逐卡同步

[C12](standards.txt#L70) · 条件性 · 生产源码

工作台与推送页各手写三份 stat-card，标题、图标、值与单位不同，框架和语义相同。调整统一图标语义或数值布局需同步六处。按一份指标卡模板计。

定位　[src/pages/DashboardPage.tsx:127](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/DashboardPage.tsx#L127) · [src/pages/DeliveriesPage.tsx:248](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/DeliveriesPage.tsx#L248)

### K-21　多页面的说明卡集合反复复制相同结构

[C12](standards.txt#L70) · 条件性 · 生产源码

四个页面的说明卡都按图标、标题、说明三个字段排列，十二份 JSX 分别维护。变更标题层级须同步这些位置。与承载指标数值的卡片用途不同，单列一项。

定位　[src/pages/DashboardPage.tsx:309](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/DashboardPage.tsx#L309) · [src/pages/PeoplePage.tsx:484](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/PeoplePage.tsx#L484) · [src/pages/AuditPage.tsx:346](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/AuditPage.tsx#L346) · [src/pages/DeliveriesPage.tsx:380](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/DeliveriesPage.tsx#L380)

### K-22　行程详情的同构字段行逐项重复

[C12](standards.txt#L70) · 条件性 · 生产源码

领导、单位、起止时间、地点、创建人等分别重复同一标签和值的结构，统一调整行布局需要逐项修改。特殊分类色标和状态控件可以保留自定义值。与 F 的同类详情字段按同一口径计一项。

定位　[src/components/ScheduleDialogs.tsx:332](../../../../schedule-miniapp-phase5-k/admin-web/src/components/ScheduleDialogs.tsx#L332) · [src/components/ScheduleDialogs.tsx:340](../../../../schedule-miniapp-phase5-k/admin-web/src/components/ScheduleDialogs.tsx#L340) · [src/components/ScheduleDialogs.tsx:387](../../../../schedule-miniapp-phase5-k/admin-web/src/components/ScheduleDialogs.tsx#L387)

### K-23　权限拒绝页和待分配页把固定账号描述为当前管理员

[M05](standards.txt#L98) · 条件性 · 生产源码

两个入口都承诺切换到管理员并用固定编号切换。用户 2 改为干部后，按钮仍写“切换为示范子公司管理员”，实际身份由更新后的用户记录决定。顶部选择器会正确显示当前角色。这里计的是操作提示与角色事实失同步，K 的切换回调没有 F 那种按 ID 选路由的问题。

定位　[src/components/PermissionDenied.tsx:47](../../../../schedule-miniapp-phase5-k/admin-web/src/components/PermissionDenied.tsx#L47) · [src/components/PendingView.tsx:39](../../../../schedule-miniapp-phase5-k/admin-web/src/components/PendingView.tsx#L39) · [src/components/Topbar.tsx:97](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Topbar.tsx#L97) · [src/context/SessionContext.tsx:160](../../../../schedule-miniapp-phase5-k/admin-web/src/context/SessionContext.tsx#L160)

### K-24　工作台把人员统计读取的所有异常都报告为权限不足

[E01](standards.txt#L123) · 正确性 · 生产源码

getPeopleSummary 的 catch 不区分 403、存储读取异常和坏数据，统一设置 summaryDenied。面板随即显示“当前样本无人员读取权限”。这会给原本有权限的管理员一个错误的故障原因。

定位　[src/pages/DashboardPage.tsx:43](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/DashboardPage.tsx#L43) · [src/pages/DashboardPage.tsx:48](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/DashboardPage.tsx#L48) · [src/pages/DashboardPage.tsx:172](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/DashboardPage.tsx#L172)

## 逐文件覆盖表

路径相对于该组的 `admin-web/`。下表记录主要审查条款族。编号可在上方清单找到，一个问题可能涉及多行。“—”表示该文件在本轮没有关联的确认项。生成文件、输入和说明仅核对来源。

| 文件 | 类别 | 主要条款 | 核对内容 | 关联问题 |
| --- | --- | --- | --- | --- |
| [README.md](../../../../schedule-miniapp-phase5-k/admin-web/README.md) | 输入或说明 | 来源与契约 | 全文核对模块范围、mock 与真实系统边界、角色权限、时间统计、持久化、命令与种子文档。已有通过声明仅视作文档，未作为本次验证证据。 | — |
| [index.html](../../../../schedule-miniapp-phase5-k/admin-web/index.html) | 生产源码 | B、W | 全文核对 zh-CN、viewport、meta、图标和本地 ESM 入口。无新增外部依赖入口。 | — |
| [package-lock.json](../../../../schedule-miniapp-phase5-k/admin-web/package-lock.json) | 生成文件 | 版本与来源 | 核对生成锁文件顶层根包、直接依赖版本与 package.json 一致，解析全部 packages 记录确认结构。未将机器生成依赖条目按手写代码风格审查。 | — |
| [package.json](../../../../schedule-miniapp-phase5-k/admin-web/package.json) | 构建配置 | M04、TS05、V06 | 全文核对 React/Vite/TS/Vitest 版本声明与 dev/build/typecheck/test/verify 脚本、ESM 模块类型。遵从现有工具不新增偏好性规范。 | — |
| [public/favicon.svg](../../../../schedule-miniapp-phase5-k/admin-web/public/favicon.svg) | 生产源码 | B、W | 完整核对 12 行：渐变定义、引用 ID、viewBox 和矢量路径均自包含。无外部依赖或交互逻辑。 | — |
| [src/App.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/App.tsx) | 生产源码 | C、M、D、E、B | 完整核对路由到六页面映射、待分配角色拦截、按路由/用户/业务日期重挂载及错误边界重置入口。key 与页面草稿生命周期一致。 | — |
| [src/components/AppShell.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/AppShell.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对侧栏/顶栏与 main/footer 语义、RouteKey 契约及 children 所有权。没有引入额外状态或复制路由配置。 | — |
| [src/components/Button.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Button.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对原生 button 属性透传、默认 type、loading 合并 disabled、图标与 spinner、尺寸变体。封装承载统一交互/视觉职责。 | — |
| [src/components/Card.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Card.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对 section/header/title/actions/body 契约、条件渲染和类名扩展。属于稳定共享布局，未按仅包装元素机械报错。 | — |
| [src/components/CategoryDialog.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/CategoryDialog.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对打开时草稿初始化、名称/色标/排序验证、create/update、拒绝反馈、提交防关闭、色标按钮名称和启停文本。关联分类更新如何通知页面刷新。 | K-07, K-14 |
| [src/components/Chip.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Chip.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对六种 ChipTone 联合、默认 tone、装饰圆点 aria-hidden 与 children。 | — |
| [src/components/CompanyDialog.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/CompanyDialog.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对新增自动编码与更新编码两种契约、输入长度、保存/失败提示、提交 busy 及初始化 Effect。与 CompaniesPage 的 loading 早返回联动核对。 | K-08 |
| [src/components/ConfirmDialog.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/ConfirmDialog.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对 Modal 包装、危险/普通确认、busy 按钮禁用与 overlay 关闭。当前同步 reset 调用未推定异步关闭漏洞。 | — |
| [src/components/EmptyState.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/EmptyState.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对空态名称、描述、可选 action、IconName 契约与装饰图标隐藏。简单展示组件职责单一。 | — |
| [src/components/FormField.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/FormField.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对 label/div 两模式、htmlFor、必填标识、错误 role=alert、提示互斥。调用方多为隐式 label 包含控件，色标多控件另有 aria-label。 | — |
| [src/components/Icon.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Icon.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对 206 行全部图标路径、IconName 联合与 Record 完整性、默认 aria-hidden/focusable 和尺寸属性。图标仅装饰，交互名称由按钮提供。 | — |
| [src/components/LoadingState.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/LoadingState.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对块级 loading 的 status/live 区域及 inline loading 输出。装饰 spinner 不重复朗读。 | — |
| [src/components/Modal.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Modal.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对 portal、标题 useId、dialog 语义、打开聚焦、overflow 恢复、Escape 订阅清理、overlay。确认缺失焦点约束/恢复且 onClose 身份变更重新执行聚焦。 | K-16, K-17 |
| [src/components/PageHeader.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/PageHeader.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对 h1、eyebrow/description/actions 条件及静态展示 Props。没有额外数据所有权。 | — |
| [src/components/Pagination.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Pagination.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对小页数与左右省略号生成、边界 disabled、页码 aria-current、pageSize 原生 select。分页上界由 API 至少一页契约支持。 | — |
| [src/components/PendingView.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/PendingView.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对待分配元数据、建档日期格式和演示管理员切换入口。role=null 功能拦截由 App 统一执行。 | K-23 |
| [src/components/PermissionDenied.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/PermissionDenied.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对模块头可选模式、当前角色/单位展示和演示切换入口。不将明确声明的本地角色模拟当作生产鉴权漏洞。 | K-23 |
| [src/components/ScheduleDialogs.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/ScheduleDialogs.tsx) | 生产源码 | W、F、C、M、D、E、B | 分段完整核对 401 行：新建/编辑草稿、领导/分类选择、北京时间转换、校验/发布/失败反馈、提交生命周期与只读详情。查明 leaders/categories 引用刷新会覆盖未保存草稿。 | K-05, K-06, K-13, K-22 |
| [src/components/Sidebar.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Sidebar.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对 ROUTES 单一模板、稳定 key、当前页 aria-current、窄屏图标导航可访问名称与 footer 文案。无私有路由副本。 | — |
| [src/components/Tabs.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Tabs.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对泛型 options/value/onChange、唯一 key 与 aria-selected。发现 tablist/tab 语义缺少方向键、roving tabindex 和 panel 关联。 | K-18 |
| [src/components/Topbar.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/Topbar.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对角色样本选择、日期草稿/验证/恢复默认、重置确认与 toast。日期输入更新使 inline onClose 引用改变，触发 Modal 聚焦 Effect。 | K-17, K-23 |
| [src/components/TrendChart.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/components/TrendChart.tsx) | 生产源码 | W、F、C、M、D、E、B | 完整核对 128 行 SVG：最大值/刻度/空数组与单点、坐标/path、唯一渐变 ID、日期稳定 key、aria-label 和隐藏表格。无需额外组件拆分。 | — |
| [src/context/SessionContext.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/context/SessionContext.tsx) | 生产源码 | C、M、D、E、B | 完整核对 URL/角色别名/存储候选选择、合法日期、API 实例依赖、用户水合、跨标签 storage 监听清理及 reset。标出渲染期 reset/写存储以及 dataVersion 对编辑草稿的影响链。 | K-13, K-15, K-23 |
| [src/context/ToastContext.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/context/ToastContext.tsx) | 生产源码 | C、M、D、E、B | 完整核对 Context 边界、唯一递增 ID、成功/失败时长、dismiss 与 aria-live、关闭按钮名称。计时器未留句柄，但宿主 Provider 常驻，未单凭这一点报告实际故障。 | — |
| [src/lib/audit.ts](../../../../schedule-miniapp-phase5-k/admin-web/src/lib/audit.ts) | 生产源码 | W、F、L、M、D、E、TS | 全文核对字段标签、对象收窄、old/new 差异提取、关联值格式化及导出摘要。跟进 AuditPage 生成 lookups 和导出路径。 | — |
| [src/lib/csv.ts](../../../../schedule-miniapp-phase5-k/admin-web/src/lib/csv.ts) | 生产源码 | W、F、L、M、D、E、TS | 全文核对逗号/引号/换行转义、公式前缀处理、BOM、Blob URL 与 DOM 元素释放。跟进行程和审计页面导出调用及 csv-audit 测试。 | — |
| [src/lib/format.ts](../../../../schedule-miniapp-phase5-k/admin-web/src/lib/format.ts) | 生产源码 | W、F、L、M、D、E、TS | 全文核对行程/推送状态文案、tone、日志来源与操作类型映射、导出日期和数值格式化。未机械合并含义不同的标签映射。 | — |
| [src/lib/stats.ts](../../../../schedule-miniapp-phase5-k/admin-web/src/lib/stats.ts) | 生产源码 | W、F、L、M、D、E、TS | 全文核对今日、周一至周日外出、七日趋势、分类计数、总量及角色非空去重。与文档规定统计口径及 stats-time 测试对照。 | K-01 |
| [src/lib/time.ts](../../../../schedule-miniapp-phase5-k/admin-web/src/lib/time.ts) | 生产源码 | W、F、L、M、D、E、TS | 全文核对北京时间格式化、日期有效性、周/日历运算、datetime-local 转换、固定写入时钟与 ISO 区间比较。执行 UTC 与北京时间跨日复现。 | K-03, K-05 |
| [src/lib/useHashRoute.ts](../../../../schedule-miniapp-phase5-k/admin-web/src/lib/useHashRoute.ts) | 生产源码 | W、F、L、M、D、E、TS | 全文核对 hash 初值、默认路由 replaceState、hashchange 监听和卸载释放、导航相同 hash 的提前返回。跟进 routes/App 接口。 | — |
| [src/main.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/main.tsx) | 生产源码 | C、M、D、E、B | 完整核对 root 存在检查、StrictMode、ToastProvider/SessionProvider/App 嵌套及全局 CSS 导入。注意 Session 初始化发生在 App 错误边界之外，但未据此单独推定故障。 | — |
| [src/mock/api.ts](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/api.ts) | 生产源码 | W、F、M、D、E、TS | 全文核对会话水合、用户/角色、公司/分类、领导/行程 CRUD、分页筛选、日志归一、推送重试。跟进 PeoplePage、ScheduleDialogs、SchedulesPage、AuditPage 与原后端调用契约，执行单位迁移、日期筛选、历史日志复现。 | K-01, K-03, K-06, K-07, K-08, K-09, K-10, K-11, K-14 |
| [src/mock/db.ts](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/db.ts) | 生产源码 | W、F、M、D、E、TS | 全文核对种子深拷贝、版本键、JSON 边界 guard、读写重置。执行含 null 用户行的持久化恢复场景，确认 guard 接受后调用崩溃。 | K-04 |
| [src/mock/permissions.ts](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/permissions.ts) | 生产源码 | W、F、M、D、E、TS | 全文核对角色、全局查看范围、单位范围及领导自身写入规则、各页面能力与标签。对照后端 deps/schedule_service，未将原生权限约定另作偏好性问题。 | K-11 |
| [src/mock/seed.json](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/seed.json) | 输入或说明 | 来源与契约 | 全文核对 8 类响应、分页及数组形状、用户/单位/档案/行程关系、日志快照、推送成功失败样本。固定样本只核对契约与来源。 | — |
| [src/mock/storage.ts](../../../../schedule-miniapp-phase5-k/admin-web/src/mock/storage.ts) | 生产源码 | W、F、M、D、E、TS | 全文核对 MemoryStorage 的 Map 语义及浏览器 localStorage 探测、失败退回内存路径，并跟进 MockStore 与 SessionContext 调用。 | — |
| [src/pages/AuditPage.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/AuditPage.tsx) | 生产源码 | W、F、C、M、D、E、B | 分段完整核对 472 行：默认七日筛选、API 权限与过期结果保护、分页、导出、lookup 水合、展开字段差异。FragmentRow 有明确行/展开职责，说明卡存在同构复制。 | K-11, K-12, K-21 |
| [src/pages/CompaniesPage.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/CompaniesPage.tsx) | 生产源码 | W、F、C、M、D、E、B | 分段完整核对 394 行：三路加载、单位选择保持、计数派生、单位/分类写权限、拒绝结果、弹窗提交后刷新。核实固定第一页遗漏新增单位，以及 loading 早返回卸载未保存弹窗。 | K-12, K-13 |
| [src/pages/DashboardPage.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/DashboardPage.tsx) | 生产源码 | W、F、C、M、D、E、B | 分段完整核对 342 行：并行读取、人员摘要拒绝分支、统计派生、趋势/分类构成/今日台账、稳定 key 与统计口径文字。三张指标卡和三张说明卡同构重复。 | K-01, K-02, K-20, K-21, K-24 |
| [src/pages/DeliveriesPage.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/DeliveriesPage.tsx) | 生产源码 | W、F、C、M、D、E、B | 分段完整核对 417 行：管理员范围、查询草稿/应用值、触发与失败计数、重复触发按钮 busy、列表状态与接收人查找。三张指标卡及说明卡同构复制。 | K-20, K-21 |
| [src/pages/PeoplePage.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/PeoplePage.tsx) | 生产源码 | W、F、C、M、D、E、B | 分段完整核对 530 行：角色编辑独立草稿、权限/管理员保护反馈、四路读取、tab/搜索/客户端分页及空态顺序。第一页当全集与 companies 刷新重置角色草稿均有调用链。未仅按多层三元或函数长度定错。 | K-10, K-12, K-13, K-18, K-19, K-21 |
| [src/pages/SchedulesPage.tsx](../../../../schedule-miniapp-phase5-k/admin-web/src/pages/SchedulesPage.tsx) | 生产源码 | W、F、C、M、D、E、B | 分段完整核对 602 行：草稿与应用筛选、分页/导出范围、可管理领导派生、历史领导回填、创建后详情、权限文案与表格。识别第一页领导/单位截断及跨标签刷新覆盖行程草稿。 | K-09, K-12 |
| [src/routes.ts](../../../../schedule-miniapp-phase5-k/admin-web/src/routes.ts) | 生产源码 | W、F、L、M、D、E、TS | 完整核对六项路由命名数据、IconName satisfies、RouteKey 派生、hash 清洗与未知值回退。导航复用同一清单。 | — |
| [src/styles/global.css](../../../../schedule-miniapp-phase5-k/admin-web/src/styles/global.css) | 生产源码 | B、W | 分块完整核对 3155 行（1–500、501–1100、1101–1700、1701–2300、2301–2800、2801–3155）：tokens、全部组件/页面选择器、表格横向滚动、modal/Toast 层级、reduced-motion 及 1360/1180/900/640 断点。未仅因单文件行数/固定表格最小宽度定错。角色 select 移除 focus shadow 记录为观察，未无视原生浏览器语义扩大结论。 | K-19 |
| [src/types/api.ts](../../../../schedule-miniapp-phase5-k/admin-web/src/types/api.ts) | 生产源码 | L、M、D、TS | 全文核对响应分页、用户角色、档案/行程输入与查询、分类、操作和变更日志、推送状态和返回类型。跟进所有共享类型的语义所有者及 mock 消费。 | — |
| [tests/api.test.ts](../../../../schedule-miniapp-phase5-k/admin-web/tests/api.test.ts) | 测试源码 | W、D、E、V01/02/04 | 全文阅读 32 个测试的真实 MockApi 入口、初始样本期望、错误状态与拒绝后原值、重读持久化、分页、日志和推送重试断言。没有把测试通过代替遗漏路径核对。 | K-02 |
| [tests/csv-audit.test.ts](../../../../schedule-miniapp-phase5-k/admin-web/tests/csv-audit.test.ts) | 测试源码 | W、D、E、V01/02/04 | 全文阅读 CSV 转义及公式文本断言、固定 lookup 边界、字段级差异与中文值断言。期望不由被测实现反算。 | — |
| [tests/helpers.ts](../../../../schedule-miniapp-phase5-k/admin-web/tests/helpers.ts) | 测试源码 | W、D、E、V01/02/04 | 全文核对每次场景独立的 MemoryStorage、共享实例重读、actor 切换、错误类型捕获及可覆盖 ScheduleInput 工厂。 | — |
| [tests/seed-contract.test.ts](../../../../schedule-miniapp-phase5-k/admin-web/tests/seed-contract.test.ts) | 测试源码 | W、D、E、V01/02/04 | 全文阅读种子字节哈希、响应包装/分页、关键样本、旧新快照和深拷贝隔离断言。对固定种子的契约测试不机械套用 mock 自证问题。 | — |
| [tests/stats-time.test.ts](../../../../schedule-miniapp-phase5-k/admin-web/tests/stats-time.test.ts) | 测试源码 | W、D、E、V01/02/04 | 全文阅读北京时间、UTC 日期转换、周边界、固定时钟、仪表盘各角色范围和人数统计断言。确认跨时区筛选并未被已有时间转换测试覆盖。 | K-02 |
| [tsconfig.json](../../../../schedule-miniapp-phase5-k/admin-web/tsconfig.json) | 构建配置 | M04、TS05、V06 | 全文核对 strict、bundler、ES2022、JSX、DOM、JSON 模块、noUncheckedIndexedAccess、noUnused 与 src 范围。 | — |
| [tsconfig.node.json](../../../../schedule-miniapp-phase5-k/admin-web/tsconfig.node.json) | 构建配置 | M04、TS05、V06 | 全文核对 Vite/Vitest 配置的 Node 类型与 ESNext/bundler 模式、noEmit 和文件范围。 | — |
| [tsconfig.test.json](../../../../schedule-miniapp-phase5-k/admin-web/tsconfig.test.json) | 构建配置 | M04、TS05、V06 | 全文核对测试继承 app 配置、Node 类型、src/tests 范围及未使用符号检查。 | — |
| [vite.config.ts](../../../../schedule-miniapp-phase5-k/admin-web/vite.config.ts) | 构建配置 | M04、TS05、V06 | 全文核对 WEB_PORT 读取、仅回环监听、React 插件、dist 输出与 sourcemap 配置，并对照 .phase5/run。 | — |
| [vitest.config.ts](../../../../schedule-miniapp-phase5-k/admin-web/vitest.config.ts) | 构建配置 | M04、TS05、V06 | 全文核对 node 环境、tests/**/*.test.ts 匹配及默认报告器。无屏蔽/跳过测试配置。 | — |
