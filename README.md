# 2026年动画评选表

从 2026 年已播出或上映的动画中为 16 个类别选择作品，保存草稿，导出 1620×2880 PNG，或生成只读分享链接。作品目录从 Bangumi 同步，并包含经 yuc.wiki 核实的补录。 [线上站点](https://nsg.itsmygo.net/)

本仓库以已上线的源代码作为 Git 管理的起点。前端位于 `annual-anime-grid-2026/`，NestJS 后端和六条迁移位于 `api/`。Nginx 只对外转发 `/api/annual-anime-grid/`。

## 本地启动

需要 Node.js 22.12 或以上和 Docker Compose。从模板创建本机环境文件，用 `openssl rand -hex 32` 分别生成随机密码和密钥。两个环境文件应使用同一个数据库密码。

```bash
cp deploy/postgres.env.example deploy/postgres.env
cp deploy/api.env.example deploy/api.env
```

填写环境文件后，启动独立的数据服务并同步目录。

```bash
docker compose up -d postgres redis
docker compose build api
docker compose run --rm api node node_modules/prisma/build/index.js migrate deploy
docker compose run --rm api node dist/cli/sync-annual-anime-grid.js
docker compose up -d api
```

在前端目录安装依赖并启动开发服务器。

```bash
cd annual-anime-grid-2026
npm ci
VITE_API_PROXY_TARGET=http://127.0.0.1:4406 npm run dev
```

## 生产更新

从已审核的 Git 提交取源码，用 `npm ci` 和 `npm run build` 构建前端。按服务器的现有发布流程部署新后端镜像，用新镜像执行 `node dist/cli/sync-annual-anime-grid.js` 刷新目录筛选结果，再切换静态目录。应用新增迁移前备份 NSG 数据库，并继续使用服务器上的 NSG 私有环境文件及其现有数据卷。切换后检查 HTTPS、目录、草稿、只读分享和封面导出。

`deploy/nginx.conf` 是生产反向代理配置，依赖站点的独立证书和 `/var/www/nsg/current`。根目录的 `compose.yaml` 提供本地隔离运行配置。生产环境继续使用 `/opt/apps/nsg` 下的专用 Compose 项目。

[前端测试和目录核对说明](annual-anime-grid-2026/README.md)
