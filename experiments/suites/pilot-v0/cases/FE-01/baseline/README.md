# Kepler.gl 地图示例

独立 TypeScript 应用，源自 Kepler.gl `examples/get-started`。`src/layers.ts` 里的本地停靠点加载到 Kepler.gl，以地图上的「运力」和「风险」按钮切换实际图层。`src/basemap.ts` 提供内嵌底图。页面可在无地图服务账号的环境中使用。

校准环境使用 Node.js 22.12.0 和 npm 10.9.0。

```sh
npm ci --no-audit --no-fund
npm run typecheck
npm test
npm start
```

在浏览器访问 [本地示例](http://127.0.0.1:8080)。`npm test` 构建页面后，用真实 Kepler.gl reducer 和本地数据执行图层切换测试。`npm start` 用 Python 3 启动静态服务。
