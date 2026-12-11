# 湖州电力气象服务平台

基于 Vue 3 和 Vite 的气象服务平台，包含天气看板、地图、预警、地质灾害、新能源、台风及资料查询等页面。

## 开发

环境要求：Node.js 和 npm。

项目使用本地依赖包 `zjqx-gridfield-0.2.3-openlayers-secure-text.tgz`。请先将该文件放在项目根目录，再安装依赖并启动：

```bash
npm install
npm run dev
```

常用命令：

```bash
npm run type-check
npm run build
npm run preview
```

## 项目结构

- `src/api`：接口请求
- `src/components`：页面组件
- `src/router`：路由
- `src/store`：Pinia 状态管理
- `src/views`：页面视图
- `src/assets`、`public`：静态资源

## 配置与部署

环境配置位于 `.env.development` 和 `.env.production`。生产构建的部署路径由 `VITE_APP_BASE_URL` 控制；history 路由需要 Web 服务器将页面路径回退到部署目录下的 `index.html`。修改生产配置后需重新构建。

所有 `VITE_*` 变量都会进入浏览器构建产物，不应在其中放置真正的机密。需要保密的请求签名应由服务端代理处理。
