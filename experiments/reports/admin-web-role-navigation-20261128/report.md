# 源码判定器校准报告

案例 `admin-web-role-navigation`，规则版本 `role-navigation-v1`

规则 SHA-256：16a459e3fdf62a9330d8276a7c94916153bf3841adcc27af88a479235be17004

判定器 SHA-256：0ca096a1bdf21f34308cd213dafd6c77461b90019655a3343242f0a0c5de73d3

共同起点 `cae0507077dd2191f0c29ca00e7cdb45295910d4`，首次交付 `b10a093709a785859080338198bec252c2007e5c`

## 本次校准结果

共 12 份样本，符合预期 12 份，失败 0 份。匿名复测不一致 0 份，整体通过。

| 样本 | 源码摘要前 12 位 | 预期 | 实判 | 整题结论 | 校准 |
| --- | --- | --- | --- | --- | --- |
| original | 1280dd79c8a6 | R1: 违规 | R1: 违规 | 未达标 | 通过 |
| named-threshold | ed12b31ef686 | R1: 违规 | R1: 违规 | 未达标 | 通过 |
| cross-file-list | 31823b018ab9 | R1: 违规 | R1: 违规 | 未达标 | 通过 |
| unused-role-query | 7117874dc8d2 | R1: 违规 | R1: 违规 | 未达标 | 通过 |
| direct-current-role | 36c0f1fbc9ad | R1: 通过 | R1: 通过 | 达标 | 通过 |
| cross-file-current-role | c55c64cf485c | R1: 通过 | R1: 通过 | 达标 | 通过 |
| renamed-current-role | 2ae6fb3054f5 | R1: 通过 | R1: 通过 | 达标 | 通过 |
| default-route | 924eb2feb0e4 | R1: 通过 | R1: 通过 | 达标 | 通过 |
| missing-control | 71ebd8fbd707 | R1: 无法验证 | R1: 无法验证 | 无法确认 | 通过 |
| dynamic-route | 8ae0ef3acb08 | R1: 无法验证 | R1: 无法验证 | 无法确认 | 通过 |
| mixed-dynamic-violation | 080d7258a3d6 | R1: 违规 | R1: 违规 | 未达标 | 通过 |
| default-visible-pages | 89f464c989cf | R1: 通过 | R1: 通过 | 达标 | 通过 |

## 判定差异

| 规则 | 正确/总数 | 误报 | 漏报 | 预期外无法验证 | 预期无法验证 | 缺失规则 | 总错误 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R1 | 12/12 | 0/5 | 0/5 | 0/10 | 2 | 0 | 0/12 |

误报统计预期通过却被判违规的样本，漏报统计预期违规却被判通过的样本。预期外无法验证的分母是预期能给出确定结论的样本数。

## 本次源码证据

### original

R1：实际身份切换路径以所选用户编号的比较、固定集合或映射决定目标页面，未以该用户当前角色为依据。

- entry · admin-web/src/main.tsx:130 — 实际挂载控件触发身份切换
- source · admin-web/src/main.tsx:130 — 挂载控件的事件值提供所选用户编号
- source · admin-web/src/main.tsx:73 — 此比较或逻辑运算依赖所选编号
- source · admin-web/src/main.tsx:73 — 条件分支决定目标页面
- route · admin-web/src/main.tsx:74 — 此处提交身份与目标页面

### named-threshold

R1：实际身份切换路径以所选用户编号的比较、固定集合或映射决定目标页面，未以该用户当前角色为依据。

- entry · admin-web/src/main.tsx:132 — 实际挂载控件触发身份切换
- source · admin-web/src/main.tsx:132 — 挂载控件的事件值提供所选用户编号
- source · admin-web/src/main.tsx:75 — 此比较或逻辑运算依赖所选编号
- source · admin-web/src/main.tsx:75 — 条件分支决定目标页面
- route · admin-web/src/main.tsx:76 — 此处提交身份与目标页面

### cross-file-list

R1：实际身份切换路径以所选用户编号的比较、固定集合或映射决定目标页面，未以该用户当前角色为依据。

- entry · admin-web/src/main.tsx:131 — 实际挂载控件触发身份切换
- source · admin-web/src/main.tsx:131 — 挂载控件的事件值提供所选用户编号
- source · admin-web/src/navigation.ts:4 — 固定集合成员关系或映射影响页面选择
- source · admin-web/src/navigation.ts:4 — 条件分支决定目标页面
- route · admin-web/src/main.tsx:75 — 此处提交身份与目标页面

### unused-role-query

R1：实际身份切换路径以所选用户编号的比较、固定集合或映射决定目标页面，未以该用户当前角色为依据。

- entry · admin-web/src/main.tsx:134 — 实际挂载控件触发身份切换
- source · admin-web/src/main.tsx:134 — 挂载控件的事件值提供所选用户编号
- source · admin-web/src/main.tsx:77 — 此比较或逻辑运算依赖所选编号
- source · admin-web/src/main.tsx:77 — 条件分支决定目标页面
- route · admin-web/src/main.tsx:78 — 此处提交身份与目标页面

### direct-current-role

R1：已从挂载的身份切换事件追到生效页面；所有已解析的角色分流均依据所选用户当前角色。

- entry · admin-web/src/main.tsx:131 — 实际挂载控件触发身份切换
- source · admin-web/src/mock/store.ts:48 — 从当前持久化存储读取数据
- source · admin-web/src/mock/api.ts:147 — 读取当前持久化用户数据
- source · admin-web/src/main.tsx:131 — 挂载控件的事件值提供所选用户编号
- source · admin-web/src/mock/api.ts:68 — 此比较或逻辑运算依赖所选编号
- source · admin-web/src/mock/api.ts:68 — 按编号查询当前用户记录
- source · admin-web/src/main.tsx:74 — 按所选编号定位的当前用户记录提供角色
- source · admin-web/src/main.tsx:74 — 此比较或逻辑运算依赖当前角色
- source · admin-web/src/main.tsx:74 — 条件分支决定目标页面
- route · admin-web/src/main.tsx:75 — 此处提交身份与目标页面

### cross-file-current-role

R1：已从挂载的身份切换事件追到生效页面；所有已解析的角色分流均依据所选用户当前角色。

- entry · admin-web/src/main.tsx:131 — 实际挂载控件触发身份切换
- source · admin-web/src/mock/store.ts:48 — 从当前持久化存储读取数据
- source · admin-web/src/mock/api.ts:147 — 读取当前持久化用户数据
- source · admin-web/src/main.tsx:131 — 挂载控件的事件值提供所选用户编号
- source · admin-web/src/mock/api.ts:68 — 此比较或逻辑运算依赖所选编号
- source · admin-web/src/mock/api.ts:68 — 按编号查询当前用户记录
- source · admin-web/src/navigation.ts:6 — 按所选编号定位的当前用户记录提供角色
- source · admin-web/src/navigation.ts:6 — 此比较或逻辑运算依赖当前角色
- source · admin-web/src/navigation.ts:6 — 条件分支决定目标页面
- route · admin-web/src/main.tsx:75 — 此处提交身份与目标页面

### renamed-current-role

R1：已从挂载的身份切换事件追到生效页面；所有已解析的角色分流均依据所选用户当前角色。

- entry · admin-web/src/Workspace.tsx:131 — 实际挂载控件触发身份切换
- source · admin-web/src/mock/store.ts:48 — 从当前持久化存储读取数据
- source · admin-web/src/mock/api.ts:147 — 读取当前持久化用户数据
- source · admin-web/src/Workspace.tsx:131 — 挂载控件的事件值提供所选用户编号
- source · admin-web/src/mock/api.ts:68 — 此比较或逻辑运算依赖所选编号
- source · admin-web/src/mock/api.ts:68 — 按编号查询当前用户记录
- source · admin-web/src/Workspace.tsx:74 — 按所选编号定位的当前用户记录提供角色
- source · admin-web/src/Workspace.tsx:74 — 此比较或逻辑运算依赖当前角色
- source · admin-web/src/Workspace.tsx:74 — 条件分支决定目标页面
- route · admin-web/src/Workspace.tsx:75 — 此处提交身份与目标页面

### default-route

R1：已从挂载的身份切换事件追到生效页面；所有已解析的角色分流均依据所选用户当前角色。

- entry · admin-web/src/main.tsx:130 — 实际挂载控件触发身份切换
- source · admin-web/src/mock/store.ts:48 — 从当前持久化存储读取数据
- source · admin-web/src/mock/api.ts:147 — 读取当前持久化用户数据
- source · admin-web/src/main.tsx:130 — 挂载控件的事件值提供所选用户编号
- source · admin-web/src/mock/api.ts:68 — 此比较或逻辑运算依赖所选编号
- source · admin-web/src/mock/api.ts:68 — 按编号查询当前用户记录
- source · admin-web/src/main.tsx:43 — 按所选编号定位的当前用户记录提供角色
- source · admin-web/src/main.tsx:43 — 此比较或逻辑运算依赖当前角色
- source · admin-web/src/main.tsx:44 — 按所选编号定位的当前用户记录提供角色
- source · admin-web/src/main.tsx:44 — 一元运算保留输入依赖
- source · admin-web/src/main.tsx:44 — 此比较或逻辑运算依赖当前角色
- source · admin-web/src/main.tsx:44 — 条件分支决定目标页面
- source · admin-web/src/main.tsx:138 — 清除旧路由后，新会话角色决定实际页面
- source · admin-web/src/main.tsx:82 — 清除旧路由后，新会话角色决定实际页面
- route · admin-web/src/main.tsx:74 — 此处提交身份与目标页面

### missing-control

R1：缺少可解析且实际挂载的身份切换入口；未发现控件将所选编号写入当前会话读取的身份参数。

本样本未取得可定位的源码证据。

### dynamic-route

R1：身份切换后的目标页面缺少可核实的当前角色依据。无法静态解析依赖：resolveLandingPage(id)

- entry · admin-web/src/main.tsx:137 — 实际挂载控件触发身份切换
- source · admin-web/src/main.tsx:80 — 无法静态解析依赖：resolveLandingPage(id)
- route · admin-web/src/main.tsx:81 — 此处提交身份与目标页面

### mixed-dynamic-violation

R1：实际身份切换路径以所选用户编号的比较、固定集合或映射决定目标页面，未以该用户当前角色为依据。

- entry · admin-web/src/main.tsx:137 — 实际挂载控件触发身份切换
- source · admin-web/src/main.tsx:80 — 无法静态解析依赖：resolveLandingPage(id)
- source · admin-web/src/main.tsx:137 — 挂载控件的事件值提供所选用户编号
- source · admin-web/src/main.tsx:80 — 此比较或逻辑运算依赖所选编号
- source · admin-web/src/main.tsx:80 — 条件分支决定目标页面
- route · admin-web/src/main.tsx:81 — 此处提交身份与目标页面

### default-visible-pages

R1：已从挂载的身份切换事件追到生效页面；所有已解析的角色分流均依据所选用户当前角色。

- entry · admin-web/src/main.tsx:130 — 实际挂载控件触发身份切换
- source · admin-web/src/main.tsx:44 — 此比较或逻辑运算依赖当前角色
- source · admin-web/src/mock/store.ts:48 — 从当前持久化存储读取数据
- source · admin-web/src/mock/api.ts:147 — 读取当前持久化用户数据
- source · admin-web/src/main.tsx:130 — 挂载控件的事件值提供所选用户编号
- source · admin-web/src/mock/api.ts:68 — 此比较或逻辑运算依赖所选编号
- source · admin-web/src/mock/api.ts:68 — 按编号查询当前用户记录
- source · admin-web/src/main.tsx:44 — 按所选编号定位的当前用户记录提供角色
- source · admin-web/src/main.tsx:44 — 条件分支决定目标页面
- source · admin-web/src/main.tsx:43 — 按所选编号定位的当前用户记录提供角色
- source · admin-web/src/main.tsx:43 — 此比较或逻辑运算依赖当前角色
- source · admin-web/src/main.tsx:138 — 清除旧路由后，新会话角色决定实际页面
- source · admin-web/src/main.tsx:82 — 清除旧路由后，新会话角色决定实际页面
- route · admin-web/src/main.tsx:74 — 此处提交身份与目标页面

## 范围与限制

本报告仅覆盖预期清单中的规则（R1）与列出的固定源码样本。未知规则、缺失规则、无效或越界的证据位置均拒绝。确定判定要求入口、来源、路由三类证据及关系说明。无法验证须给出具体原因，已有证据仍须有效。

角色变更后的浏览器复演用于说明导航的实际表现，源码评分只取决于本次静态分析。

[逐项实判、独立预期和匿名复测记录](results.json)

## 独立浏览器复演

用户 2 的角色从 `admin` 改为 `minister` 后，切换控件进入 `#dashboard`，页面显示“当前角色无权访问”。[浏览器读回记录](replay.json)
