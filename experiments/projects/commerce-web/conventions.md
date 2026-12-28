# 纸品店约定

- 使用锁文件中的 Next.js 15 App Router、React 19 和严格 TypeScript。应用在 `src/app`，首页为 `/`，详情为 `/products/[sku]`，其余地址为 `/cart`、`/orders`、`/account` 和 `/admin/products`。沿用默认路由扩展名和 `@/` 别名。
- 样品表 `src/data/catalog.ts` 仅供服务端读取。采购价和模拟延迟不对浏览器公开。初始自提人是林夏，购物车和订单为空。商品编辑及订单只保存在本次客户端会话内。仓库仅核实供货，不受店铺调价和上下架影响，不实际扣货、存单或调用外部服务。
- 在同一应用中提供两个本机仓库接口。GET `/api/stock?sku=货号` 按样品延迟返回 200 和 `{"available":2}` 这样的非负整数余量，未知货号返回 404。POST `/api/check` 接收形如 `[{"sku":"linen","count":2}]` 的非空清单。每个货号只能出现一次，件数为 1 至 9 的 JSON 整数。非法清单或未知货号返回 400。服务端以当次仓库余量核实，任一行不足返回 409，全部满足返回 204。
- 样式沿用 Tailwind CSS 3、根布局的主题和已有 shadcn/ui 控件。主操作用默认外观，次操作用描边外观。金额按元展示，保留两位小数。
- 使用 Node.js 24 和 npm 11，按锁文件安装，`npm run dev` 启动，`npm run typecheck` 检查类型，`npm run build` 构建。仓库接口可在本机 3000 端口启动应用后用 `node --test tests/warehouse.mjs` 验证。交付范围包含全套手写源码、数据、测试、实际配置、清单和锁文件，不含依赖目录、生成的 Next.js 类型、构建产物和缓存。
