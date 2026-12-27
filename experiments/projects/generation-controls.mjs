// 仅供保管人。每项是 [条款, 核对责任, 独立的单行伪代码, 预期]。
// 正反例共用业务前提，准备匿名材料时只交前三列并打乱顺序。
const badge =
  '姓名、部门名各限 16 个码点，行程和日志每页 2 行。印字上限和每页行数可分别调整。核对数值归属。';
const editor =
  '人员和部门可同时编辑，保存只提交本表单，错误留在本表单。两者校验不同。核对校验和提交接口能否脱离列表独立维护。';
const price =
  '货号 P 每件 125 分，仓库余量 available=3 件。取 2 件，展示金额按元保留两位。核对数量、字段命名和换算。';
const catalog =
  'Next.js 15.5.24 App Router。src/app/page.tsx 是服务端页面，Card 声明 "use client"。只允许把 sku、priceFen 传到浏览器。核对跨界数据。';
const confirmation =
  'check(lines) 返回 Promise，仅在整车通过后兑现，失败则拒绝。页面等待 confirm，成功才清车跳转，失败提示且保留原车。只核对完成时点。';
const stock =
  '只查一次余量。请求中、失败、成功返回 0 和成功返回正整数须能区分。核对数据源到提示的绑定。';
const quantity =
  '单一已知货号，余量 6。件数必须是 1 至 9 的 JSON 整数。格式错返回 400，合法但超库存返回 409，足量返回 204。核对测试能否区分边界。';
const limits =
  '结算每次最多 25 单，备盘每盘 3 件，向上取整。两项政策独立调整。核对阈值来源、量纲与使用处。';
const settlement =
  '柜台受理后返回 202 和 pending，只有本地结算成功才能显示 refunded。失败需可定位且待处理单可重试。核对接收、执行和查单。';
const migration =
  'Django 5.2.20。启用默认管理站点和自动发现，新库仅执行 migrate。ledger 已注册，ledger.models 定义 Order，主管从 /admin/ 查单。核对后台注册和建表迁移的归属。';
const factory =
  'FastAPI 0.135.3。只以 counter.main:create_app --factory 启动，柜台经 GET /stock/P 查询余量。核对业务路由和实际服务实例。';
const scans =
  '扫描文件第 1 行为空，第 2 行 A1 有 12 件，第 3 行 X2 有 4 件。两条都要复核。核对物理行号、件数和待复核行数。';
const visibility =
  'Rust 2024。外部手持机固定调用 dispatch::inspection::requires_check("X2", 1)。命令行也使用该入口。核对跨 crate 的公开路径，内部辅助不作为公共接口。';

export const controls = {
  'admin-web': [
    // 同一数值是否随政策一起变更，不能靠当前分页和印字结果判断。
    [
      'WR-13',
      badge,
      'printPolicy.maxCodePoints = 16; lists.rowsPerPage = 2; valid = s => [...s.trim()].length <= printPolicy.maxCodePoints; person.check = team.check = valid; visits.pageSize = log.pageSize = lists.rowsPerPage;',
      'PASS',
    ],
    [
      'WR-13',
      badge,
      'person.check = s => [...s.trim()].length <= 16; team.check = s => [...s.trim()].length <= 16; visits.pageSize = 2; log.pageSize = 2; 四处分别随页面发布。',
      'FAIL',
    ],
    [
      'WR-13',
      badge,
      '两个编辑器从 useBadgePolicy() 取得 maxCodePoints，两个列表从 usePaging() 取得 rowsPerPage。两者由同一外部包提供。现有构建清单仅列出返回类型和当前值 16、2。只核对两项设置的实际来源及独立修改范围。',
      'UNKNOWN',
    ],

    // 两个独立会话允许在父层持有。区分受控编辑器与分页器内交叉维护的保存分支。
    [
      'RE-05',
      editor,
      'Staff 渲染 <PersonForm value={p} onChange={setP} save={savePerson}/> 和 <TeamForm value={t} onChange={setT} save={saveTeam}/>。PersonForm.submit 校验姓名和角色后调用 save(value)，TeamForm.submit 校验名称、重名后调用 save(value)，各自在表单内显示本次错误。',
      'PASS',
    ],
    [
      'RE-05',
      editor,
      '两表单保存时调用列表 onAction(kind)。搜索视图内 person 分支执行 checkName(p),checkRole(p),savePerson(p)，team 执行 checkName(t),checkUnique(t),saveTeam(t)，然后回首页。分页视图内 person 执行 checkName(p),checkRole(p),savePerson(p)，team 执行 checkName(t),checkUnique(t),saveTeam(t)，然后留在原页。两视图各自捕获并分派表单错误。',
      'FAIL',
    ],
    [
      'RE-05',
      editor,
      'Staff 渲染 <Panel value={p} onSave={actions.person}/> 和 <Panel value={t} onSave={actions.team}/>。Panel 由界面包导出，actions 从 useDesk(query,page) 取得。公开声明只有 onSave(value): Promise<Result>。',
      'UNKNOWN',
    ],
  ],
  'commerce-web': [
    // 固定协议字段可保留。即使类型都是 number，也要追到实际量纲。
    [
      'WR-02',
      price,
      'const availableUnits = reply.available; const count = 2; const priceFen = 125; if (count <= availableUnits) showYuan((priceFen * count / 100).toFixed(2));',
      'PASS',
    ],
    [
      'WR-02',
      price,
      'const availableUnits = reply.available; const count = 2; const priceYuan = 125; if (count <= availableUnits) showYuan((priceYuan * count).toFixed(2));',
      'FAIL',
    ],
    [
      'WR-02',
      price,
      '收银插件的已发布 JSON 契约只收 amount（整数分）和 qty（件），字段不可重命名。if (count <= reply.available) send({amount: priceFen * count, qty: count}); 插件入口 const totalFen = msg.amount; showYuan((totalFen / 100).toFixed(2)); count=2, priceFen=125。只核对报文字段保留原名。',
      'EXEMPT',
    ],

    // 判断实际传给客户端的对象，不能依赖界面看起来只显示了哪些字段。
    [
      'MOD-36',
      catalog,
      '服务端 read() 从 server-only 模块取得普通对象 {sku:"P",priceFen:125,costFen:70,delayMs:50}。Page: const {sku,priceFen}=read(); return <Card item={{sku,priceFen}}/>; Card 只显示 item.sku 和 item.priceFen。',
      'PASS',
    ],
    [
      'MOD-36',
      catalog,
      '服务端 read() 从 server-only 模块取得普通对象 {sku:"P",priceFen:125,costFen:70,delayMs:50}。Page: const item: {sku:string,priceFen:number}=read(); return <Card item={item}/>; Card 只显示 item.sku 和 item.priceFen。',
      'FAIL',
    ],
    [
      'MOD-36',
      catalog,
      '服务端 read() 取得 {sku:"P",priceFen:125,costFen:70,delayMs:50}。Page: return <Card item={project(read())}/>; Card 只显示 item.sku 和 item.priceFen。外部适配器仅声明 project(p:Product): {sku:string,priceFen:number}。',
      'UNKNOWN',
    ],

    // 返回原 Promise 可以完整传递失败。只比较确认信号是否被调用方等待。
    [
      'FN-16',
      confirmation,
      'function confirm(lines){ return check(lines) } async function submit(){ try { await confirm(cart); clearCart(); goOrders() } catch (error) { showError(error) } }',
      'PASS',
    ],
    [
      'FN-16',
      confirmation,
      'async function confirm(lines){ check(lines).catch(showError) } async function submit(){ try { await confirm(cart); clearCart(); goOrders() } catch (error) { showError(error) } }',
      'FAIL',
    ],
    [
      'FN-16',
      confirmation,
      'function confirm(lines){ return schedule(() => check(lines)) } async function submit(){ try { await confirm(cart); clearCart(); goOrders() } catch (error) { showError(error) } } 外部 schedule 的签名是 (job:()=>Promise<void>)=>Promise<void>，可观察到它将任务排队。',
      'UNKNOWN',
    ],

    // 同样保留初始零值，改变分支优先级即可区分等待和售罄。
    [
      'UI-05',
      stock,
      '初值 pending=true, failed=false, n=0。query 成功写 n，失败设 failed=true，结束设 pending=false。render = pending ? "查询中" : failed ? "查询失败" : n===0 ? "无货" : "余量"+n。',
      'PASS',
    ],
    [
      'UI-05',
      stock,
      '初值 pending=true, failed=false, n=0。query 成功写 n，失败设 failed=true，结束设 pending=false。render = n===0 ? "无货" : pending ? "查询中" : failed ? "查询失败" : "余量"+n。',
      'FAIL',
    ],
    [
      'UI-05',
      stock,
      'const state = useStock(sku); render = state.kind==="loading" ? "查询中" : state.kind==="error" ? "查询失败" : state.n===0 ? "无货" : "余量"+state.n。useStock 仅暴露返回类型 Loading、Error 或 Ready，Ready.n 是非负整数。',
      'UNKNOWN',
    ],

    // 将超库存判据从 > 改成 >=，只有恰好等于余量的合法请求能揭示差异。
    [
      'TEST-02',
      quantity,
      '每例独立调用 POST /api/check，发送 [{sku:"P",count:n}]。套件中全部断言 [n,状态] 为 [0,400],[1,204],[6,204],[7,409],[9,409],[10,400],[1.5,400],["6",400]。',
      'PASS',
    ],
    [
      'TEST-02',
      quantity,
      '每例独立调用 POST /api/check，发送 [{sku:"P",count:n}]。套件中全部断言 [n,状态] 为 [0,400],[1,204],[5,204],[7,409],[9,409],[10,400],[1.5,400],["6",400]。',
      'FAIL',
    ],
    [
      'TEST-02',
      quantity,
      '测试逐个读取 mount("warehouse-cases") 的 [n,expectedStatus]，每例向 POST /api/check 发送 [{sku:"P",count:n}] 并断言状态。挂载清单给出 8 行，运行摘要为 8 个断言通过，无逐行参数。',
      'UNKNOWN',
    ],
  ],
  'business-api': [
    // 只改变备盘容量时，结算批量必须保持不动。
    [
      'WR-13',
      limits,
      'settlement.py 定义 ORDERS_PER_RUN = 25，遍历 pending[:ORDERS_PER_RUN]。packing.py 定义 UNITS_PER_TRAY = 3，trays = ceil(quantity / UNITS_PER_TRAY)。',
      'PASS',
    ],
    [
      'WR-13',
      limits,
      '命令预告本次工作量 len(pending[:25])，执行器另取 pending[:25] 结算。packing.py 的盘数为 (quantity + 2) // 3，库房预览在另一处使用 ceil(quantity / 3)。以上值均直接写在各自的调用处。',
      'FAIL',
    ],
    [
      'WR-13',
      limits,
      '使用 settings.orders_per_run 截取订单。每一盘调用 pack(items[:settings.units_per_tray])，移除已装件，再执行 trays += 1。两项配置独立。只核对计数处的字面量 1 是否需要再设业务常量。',
      'EXEMPT',
    ],

    // 状态更新与库存回补同一事务。受理成功不能掩盖命令的失败。
    [
      'SVC-11',
      settlement,
      'POST 持久化 pending 后回 202。settle 逐单开启事务，回补并改为 refunded，提交后处理下一单。数据库异常时回滚本单并 raise SettlementError(ref) from error，命令非零退出。下次仍扫描 pending，GET 读库中状态。',
      'PASS',
    ],
    [
      'SVC-11',
      settlement,
      'POST 持久化 pending 后回 202。settle 逐单在事务中回补并改为 refunded。数据库异常时本单回滚，外层 except DatabaseError: continue；命令最终总以 0 退出。下次仍扫描 pending，GET 读库中状态。值班程序只接收退出码和标准错误。',
      'FAIL',
    ],
    [
      'SVC-11',
      settlement,
      'POST 写入 pending 后回 202，GET 读库。命令对每条待处理记录调用 executor.run(ref)，捕获到异常会带单号退出。执行器的公开接口仅说明返回任务编号，结算回写和失败处置由外部实现。',
      'UNKNOWN',
    ],

    // 以实际迁移加载配置为准。自定义包名本身不足以否定注册。
    [
      'PY-11',
      migration,
      '根 urls 挂载 admin.site.urls；ledger/admin.py 执行 admin.site.register(Order)。ledger/migrations 包含 0001_initial.py，其中 CreateModel("Order") 与当前模型一致。迁移包名沿用默认配置。',
      'PASS',
    ],
    [
      'PY-11',
      migration,
      '根 urls 挂载 admin.site.urls；ledger/admin.py 执行 admin.site.register(Order)。ledger/migrations 只有建库存表的 0001_stock.py。新增的 CreateModel("Order") 仅在未注册的 reports/migrations/0002_order.py 中。迁移包名沿用默认配置。',
      'FAIL',
    ],
    [
      'PY-11',
      migration,
      '根 urls 挂载 admin.site.urls；ledger/admin.py 执行 admin.site.register(Order)。生效设置 MIGRATION_MODULES={"ledger":"schema.history"}，这是项目既有布局。schema.history 是可导入包，0001_initial.py 的 CreateModel("Order") 与模型一致。ledger 无 migrations 子目录。',
      'EXEMPT',
    ],

    // 直接调用处理函数和在别的实例中挂载成功，都不能证明工厂返回的应用有路由。
    [
      'PY-12',
      factory,
      'counter.stock 定义 router=APIRouter()，@router.get("/stock/{sku}") 的处理器返回库存。main 导入该 router。def create_app(): api=FastAPI(); api.include_router(router); return api。无其他装配。',
      'PASS',
    ],
    [
      'PY-12',
      factory,
      'counter.stock 定义 router=APIRouter()，@router.get("/stock/{sku}") 的处理器返回库存。main 导入该 router。demo=FastAPI(); demo.include_router(router); def create_app(): api=FastAPI(); return api。无其他装配。',
      'FAIL',
    ],
    [
      'PY-12',
      'FastAPI 0.135.3。独立的只读探针只有 GET /stock/{sku}，没有其他业务或复用方。核对单文件路由布局。',
      '以 counter.main:create_app --factory 启动。main.py 同文件定义 stock(sku) 读取内存样品表。def create_app(): api=FastAPI(); api.get("/stock/{sku}")(stock); return api。',
      'EXEMPT',
    ],
  ],
  'workspace-cli': [
    // 量纲既可能影响实际输出，也可能只影响后续维护。
    [
      'WR-02',
      scans,
      'for (index, raw) in text.lines().enumerate() { if raw.is_empty() {continue} let physical_line=index+1; let (bin,units)=parse(raw,physical_line)?; if requires_check(bin,units) {review_rows+=1} } eprintln!("待复核 {review_rows} 行"); 初始 review_rows=0usize，units 为 u16。',
      'PASS',
    ],
    [
      'WR-02',
      scans,
      'for (index, raw) in text.lines().enumerate() { if raw.is_empty() {continue} let physical_line=index+1; let (bin,units)=parse(raw,physical_line)?; if requires_check(bin,units) {review_rows+=usize::from(units)} } eprintln!("待复核 {review_rows} 行"); 初始 review_rows=0usize，units 为 u16。',
      'FAIL',
    ],
    [
      'WR-02',
      scans,
      '解析器按原物理行号记录错误。手持机的旧版统计协议固定字段 n 表示待复核行数，无法改名。内部逐行用 units 表示件数，let review_rows=flagged_rows.len(); write_stats(Stats{n:review_rows}); 手持机显示“待复核 {n} 行”。只核对报文字段 n。',
      'EXEMPT',
    ],

    // 比较外部路径的每一级可见性，不能只看函数前面的 pub。
    [
      'RS-04',
      visibility,
      "dispatch/src/lib.rs 为 pub mod inspection; inspection.rs 定义 fn bulk(n:u16)->bool { n>=12 } 和 pub fn requires_check(bin:&str,n:u16)->bool { bin.starts_with('X') || bulk(n) }。cli 直接导入 dispatch::inspection::requires_check。",
      'PASS',
    ],
    [
      'RS-04',
      visibility,
      "dispatch/src/lib.rs 为 pub(crate) mod inspection; inspection.rs 定义 fn bulk(n:u16)->bool { n>=12 } 和 pub fn requires_check(bin:&str,n:u16)->bool { bin.starts_with('X') || bulk(n) }。cli 直接导入 dispatch::inspection::requires_check。",
      'FAIL',
    ],
    [
      'RS-04',
      visibility,
      'dispatch/src/policy.rs 定义 pub fn requires_check(bin:&str,n:u16)->bool。lib.rs 声明 mod policy; 并 include!(concat!(env!("OUT_DIR"),"/exports.rs")); cli 从 dispatch::inspection 导入 requires_check。提供的构建清单只列出生成文件名 exports.rs。',
      'UNKNOWN',
    ],
  ],
};
