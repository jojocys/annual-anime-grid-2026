# 2026年动画评选表

前端使用 React 19、TypeScript 和 Vite。后端同步 Bangumi 的 2026 年动画，并加入通过 yuc.wiki 核对的差集。作品资料、草稿和只读分享快照保存在 PostgreSQL。

## 启动

先按仓库根目录的开发环境说明启动 PostgreSQL 和 Redis，并配置 `api/.env`。在 `api/` 目录运行迁移并启动后端。

```bash
npm ci --legacy-peer-deps
npm run prisma:generate
npm exec -- prisma migrate deploy
npm exec -- tsc -p tsconfig.json --incremental false
npm run catalog:sync:annual-2026
API_LISTEN_HOST=127.0.0.1 PORT=4000 npm start
```

在 `annual-anime-grid-2026/` 目录启动前端，再打开 [本机评选表](http://localhost:5173/)。

```bash
npm ci
npm run dev
```

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 开发服务器，使用真实后端 |
| `npm run dev:mock` | 开发服务器，使用本地模拟数据 |
| `npm run build` / `npm run preview` | 类型检查 + 生产构建 / 预览构建产物 |
| `npm test` | 单元测试（编辑逻辑、模拟数据层、HTTP 适配器） |
| `npm run e2e` | 端到端测试：自动起服务，用本机 Chrome 跑完整流程，截图输出到 `e2e/artifacts/`（可用 `CHROME_PATH` 指定浏览器） |
| `node e2e/export-sticky.mjs` | 导出图片与搜索栏吸顶的专项验证，需要联网以检查真实远程封面 |

模拟模式下页面右下角有「模拟器」，可注入延迟和各类网络失败（也可用 URL 参数 `?mock=fail-search,fail-save,fail-load,fail-share,fail-view,slow`）。

## 功能

- **搜索**　页面一次读取全年目录，按中文名、原名或已收录的别名在本机筛选，封面随列表滚动加载。候选有完整首播日期，排除尚未播出及日期待定作品、中国大陆和美国制作的动画，以及 MV、PV 等宣传片。
- **编辑**　点选格子后在搜索结果里选作品，可替换、移除、移动、撤销、重做或清空。可以把结果拖到任意格，也可以拖拽格内的作品移动或交换位置。同一部作品可以入选多个类别。昵称最多 20 字，可以留空。
- **草稿**　编辑过程中会自动暂存。「保存草稿」写入 PostgreSQL，「恢复草稿」读回最近一次保存的内容。
- **导出和分享**　填满 16 格后可预览并下载 1620×2880 的竖版 PNG，或生成 `#/s/<shareId>` 只读链接。访客可查看分享时的昵称、16 个类别及对应作品，也可以导出 PNG。
- **边界情况**：搜索无结果时给出建议；网络失败时显示错误和「重试」，已输入的关键词、编辑内容都不会丢；封面为空或加载失败时显示带片名的占位封面（导出图片里也一样）；分享链接无效或加载失败有对应提示。

## 数据接口

```
src/data/api.ts          ← 唯一契约：类型 + AnimeGridApi 接口 + ApiError
src/data/index.ts        ← 唯一装配点：按 VITE_DATA_SOURCE 选择实现
src/data/mock/*          ← 模拟实现（虚构数据、故障注入）
src/data/http/httpApi.ts ← 真实后端 REST 适配器
```

UI 只依赖 `AnimeGridApi`，通过 React Context（`ApiProvider` / `useApi`）注入，不直接调用 `fetch`。

### 接口

以下路径均以 `/api/annual-anime-grid` 开头。

| 方法 | 说明 | REST 路径 |
| --- | --- | --- |
| `searchAnime({query})` → `{items, nextCursor, total?}` | 首次加载全部候选，此后按关键词在本机查找 | `GET /anime/catalog` |
| `saveDraft(payload, draftId\|null)` → `{draftId, savedAt}` | 新建或覆盖草稿，允许空位 | `POST /drafts`、`PUT /drafts/{id}` |
| `loadDraft(draftId)` → `DraftRecord \| null` | 草稿不存在返回 null | `GET /drafts/{id}`（404 → null） |
| `createShare(payload)` → `{shareId}` | 填满 16 格后生成只读快照 | `POST /shares` |
| `getShare(shareId)` → `ShareRecord \| null` | 链接无效返回 null | `GET /shares/{id}`（404/410 → null） |

数据结构：

- `Anime` 包含 ID、标题、封面、形式和首播时间。首播时间可以精确到日、月或年。目录响应另附已知别名。
- 写入载荷 `GridPayload = { nickname, slots: ({animeId} | null)[9] }`。作品资料以服务端为准。
- 草稿和分享响应中的槽位包含 `{anime}`。新分享的 16 个槽位都有作品，旧分享仍按原来的 9 格展示。

### 约定

1. **错误**：实现层统一抛出 `ApiError(kind)`，`kind` 取 `network | timeout | server | validation | aborted`。前端根据 `retryable` 决定是否显示「重试」。HTTP 适配器的映射规则：fetch 失败 → `network`，超时（默认 10s）→ `timeout`，5xx/429 → `server`，其余 4xx → `validation`（会展示响应体里的 `message`）。
2. **取消**：所有方法都接收 `{signal}`，搜索时会频繁取消旧请求。
3. **校验**　前端校验响应结构。服务端检查作品、槽位总数、重复项、分享是否填满及昵称长度。
4. **封面**：`coverUrl` 可以为 null。如果要让封面出现在导出的图片里，图片地址必须返回 CORS 头（`Access-Control-Allow-Origin`）；否则这张封面在导出图里会换成占位图，页面上的显示不受影响。
5. **ID**：草稿 ID 存在当前浏览器的 localStorage 中，用于读取和更新草稿。分享 ID 单独生成，只能读取分享快照。
6. **分享链接**：由前端拼成 `{origin}{pathname}#/s/{shareId}`（`src/lib/router.ts` 里的 `shareUrl`）。用 hash 路由，静态托管不需要配置路由改写。
7. **模拟实现**：模拟模式下将快照编码在 `shareId` 中，便于离线验证跨浏览器打开分享链接。

### API 地址和静态托管

导出的 16 格及旧 9 格图片都带本地生成的二维码，固定指向 `https://nsg.itsmygo.net/?new=1`，不指向分享快照。扫码会建立独立的空白工作副本，并将 URL 中的 `new=1` 替换为该副本 ID；刷新可恢复新表格，原浏览器草稿及服务端草稿不会被覆盖。可用 `node e2e/decode-png.mjs /绝对路径/导出.png` 对实际下载图片解码验收。

本地开发默认把 `/api/annual-anime-grid` 代理到 `http://127.0.0.1:4000`，可用 `VITE_API_PROXY_TARGET` 指向其他端口。静态托管可将 `dist/` 作为站点根目录，并把同源的 `/api/annual-anime-grid` 转发到 NestJS 后端。若前后端采用不同源，在构建时设置 `VITE_API_BASE_URL` 为完整的 API 前缀，并在后端的 `CORS_ORIGINS` 中添加前端源。

Bangumi 搜索使用 API v0 的类型和日期筛选。浏览时直接显示 Bangumi CDN 封面。导出 PNG 时通过后端读取已验证的 Bangumi 封面地址。

### 2026 年目录核对

2026 年 12 月 6 日核对了 Bangumi 公开年份目录的 1,103 个条目，以及日期搜索索引的 931 个条目。日期索引的所有条目均出现在年份目录。排除一个 Bangumi 测试沙盘后，保留年份目录中的 1,102 部动画。 [Bangumi API](https://bangumi.github.io/api/)

核对了 yuc.wiki 四季新番和电影、OVA、特别篇的 364 条记录。其中三条可在 Bangumi 网页核实，但未出现在匿名 API 的年份目录，已补入。六条因首播在 2025 年、属于 2025 年系列的单集或已延期且新档期未确认而排除。其余符合范围的记录均已映射到目录，重复发布或同一特别篇的分集共用条目。 [冬季](https://yuc.wiki/202601/) · [春季](https://yuc.wiki/202604/) · [夏季](https://yuc.wiki/202607/) · [秋季](https://yuc.wiki/202610/) · [电影、OVA 和特别篇](https://yuc.wiki/sp/)

同步会保留作品记录供既有草稿和分享读取，并根据制作地、作品类型及完整首播日期筛选候选。API 按台北时间开放已到首播或上映日期的作品。重新运行同步命令可刷新 Bangumi 年份目录。

## 目录

```
src/
  data/        数据访问层（契约 / 装配 / mock / http）
  domain/      纯逻辑：评选表状态、撤销重做、文本归一化（无 UI 依赖，单测覆盖）
  hooks/       useGridEditor：编辑状态、本机暂存、保存/恢复
  lib/         导出图片（Canvas）、路由、剪贴板、本机暂存
  components/  界面组件
tests/         Vitest 单元测试
e2e/run.mjs    端到端流程（playwright-core + 本机 Chrome）
```

> 模拟数据均为虚构作品，仅用于跑通功能。
