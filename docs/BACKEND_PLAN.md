# 后端方向、计划与框架（提案）

2026-12-19。本文只是提案，这一轮没有改后端代码。前端这一轮的改动见 [架构](ARCHITECTURE.md) 的「长章节排版」和「头像」两行；它们没有改变网关依赖的任何东西（见第 4 节）。规模数字取自 [线上快照](LIVE_SNAPSHOT.md)。

## 1. 现状

| 部分 | 代码 | 做法 |
| --- | --- | --- |
| 网关 | `gateway/server.py`（约 1100 行） | 标准库 `ThreadingHTTPServer`。一个 `Handler` 用 if 分支分发约 30 条路由，同时负责鉴权、限流、CSP、静态文件、gzip、统计和服务器端拼 HTML |
| 页面外壳 | `server.py` 的 `Site.__init__` | 启动时用 BeautifulSoup 读 `dist/library/index.html`，删掉一部分节点，得到筛选页、后台页共用的外壳 |
| 校对与标记 | `gateway/proofreading.py`、`proofreading.js` | 用 BeautifulSoup 解析构建好的阅读页，按 `.blocks > .blk > .zh` 取段落。段落定位是「全文摘要（revision）+ 段落文字摘要 + 句号」。脚本在每次请求时插进 HTML |
| 组内协作 | `panel.py`、`team_pages.py`、`team.js` | 昵称会话、圈内外身份、评分、建议；服务器端拼 HTML |
| 统计 | `dashboard.py`、`visits.js` | 每个 HTML 响应插一张访问凭据（`data-view`），页面可见后回报 |
| 漫画校对 | `comic-review/server.py`（WSGI，约 220 行） | 独立进程、独立 SQLite、独立限流；图片经 CloudFront → Worker → 私有 R2 |
| 状态 | 各模块各自 `CREATE TABLE IF NOT EXISTS` | 网关的 19 张表都在 `screening.sqlite3` 里，中文和十语漫画各有一个 `feedback.sqlite3`；没有迁移版本号；每次请求新开连接 |
| 部署 | `beta.py`、`Dockerfile`、`compose.yaml`、`deploy/Caddyfile.example`、`ops/` | Caddy 终止 HTTPS 并转发到单个网关容器；systemd 定时做 SQLite 快照 |
| 主站契约 | `api/openapi.yaml`（Rat-webs API 1.8.1）、`api/PATHS.md` | 主站后端（身份 v2、评论、问答、进度）的接口契约。本仓库的网关没有实现它 |

实测（本机，已登录，开 gzip，取 20 次中位数）：《坠机》1.2 的 HTML 经网关 13.2 ms，同一文件经纯静态服务 9.2 ms；其他页面两者相差不到 1.5 ms。**单次请求的开销不是问题**，问题在结构。

## 2. 问题（按影响排序）

1. **改一个字，整章的反馈都看不见。** revision 是整页所有段落的摘要，任何一段改动都换一个 revision，旧 revision 下的改稿、标记和段评不再显示在新正文上。《坠机》1.2 有 798 段，修一个错别字就让 798 段的反馈全部失效。漫画按页版本绑定，没有这个问题。
2. **前后端靠抓 DOM 连在一起。** 网关从构建产物里按类名找段落、找外壳、找设置面板，再用正则插脚本。约定没写在一处，前端改一个类名，后端可能悄悄失灵，测试也不一定发现（见第 4 节清单）。
3. **HTML 每次都不一样，所以不能缓存。** 访问凭据、校对脚本的 `data-actor` 都写在 HTML 里，响应只能 `private, no-store`。最大的那部分字节（长章节 85 KB gzip）每次翻页都要从源站重新取，CDN 帮不上忙，对国内移动网络的读者最不利。
4. **一个类管所有事。** 路由、鉴权、限流、渲染、统计都在 `Handler` 里，加功能就是加 if 分支。服务器端拼的 HTML 与 Astro 前端是两套样式和两套组件。
5. **状态没有迁移机制。** 表结构靠 `IF NOT EXISTS` 和零散的补列，生产库升级时无法确认处于哪个版本；限流计数在进程内，重启清零，无法多副本。
6. **三套身份。** 昵称会话、管理员密码会话、所有者入口链接；`api/openapi.yaml` 还定义了主站的身份 v2（`__Host-library` cookie）。漫画服务另有一套读者标识。
7. **漫画是另一个服务。** 后台通过只读挂载对方的库来出统计，两边各自限流、各自记访问。
8. **缓存和类型的小缺口。** `/media/` 一律缓存一天，但这一轮起 `/media/avatars/` 的文件名就是内容摘要，可以缓存一年；`STATIC_MIME` 没写 `.webp` / `.avif`，Python 3.10 且系统没有 mime.types 时会按二进制发送。
9. **看不见运行情况。** 日志只有限流计数，没有请求耗时、错误率和慢查询。另有一个已知失败的测试（`test_media_catalogue_detail_counts_and_old_receipts`，漫画标题乱码）。

## 3. 方向：静态优先，接口最小

原则：**阅读页对所有人都是同一个文件，个人化的东西都走 JSON 接口。** 后端不再改写 HTML，不再解析 HTML。

```mermaid
flowchart LR
    U["浏览器"] --> E["Caddy（HTTPS、限流、压缩、缓存头）"]
    E -->|"/*（HTML、/_astro、/media、/data）"| S["site/dist 静态文件，构建时预压缩"]
    E -->|"/api/*"| A["API 服务（Python ASGI）"]
    A --> D["SQLite（WAL，单库，带迁移版本）"]
    A -.部署后读取.-> M["/data/anchors.json 段落指纹"]
    E -->|"漫画图片"| R["CloudFront → Worker → R2（不变）"]
```

| 选择 | 建议 | 理由 |
| --- | --- | --- |
| 语言 | 继续用 Python | 现有 44 个测试、运维脚本和团队习惯都在 Python；换语言的成本远大于收益 |
| Web 框架 | Starlette（或 FastAPI）+ uvicorn | 体积小，ASGI 原生，路由、中间件、依赖注入都有；FastAPI 能从类型生成 OpenAPI，便于与 `api/openapi.yaml` 对照 |
| 数据模型 | Pydantic，按 `api/openapi.yaml` 写；契约测试用 Schemathesis | 契约只有一份，前后端改动在同一个提交里一起改（openapi.yaml 开头已有这条规矩） |
| 数据库 | 仍用 SQLite，单库、WAL、`PRAGMA user_version` + 按序号的 SQL 迁移文件 | 现有规模（一个组、667 篇归档、128 个阅读页）远低于 SQLite 的上限；不引入数据库服务器，备份方式不变（`ops/backup.py`） |
| 限流 | 放到 Caddy（需要自编译加入 caddy-ratelimit 插件）或库里的计数表 | 进程重启不清零，可以多副本 |
| HTML 生成 | 全部交给 Astro | 后台、校对广场、筛选页都改为静态页面 + JSON，样式和组件只有一套 |
| 不做 | 不上 SPA 框架，不上 ORM 全家桶，不引入 Postgres、Redis、消息队列 | 这些解决的是这里没有的问题 |

## 4. 前后端契约

### 4.1 现在网关依赖的前端结构（本轮全部保留）

| 用途 | 选择器或数据 |
| --- | --- |
| 页面外壳 | `main#main`、`header.site-header`、`.site-nav a[href]`、`#settings [data-pref="mode"]`、`[data-pref="terms"]`、`.panel-note`；外壳会删掉无 `src` 的 `script[type=module]` |
| 段落 | `.blocks > .blk > .zh`（按顺序），对照译文 `:scope > .en`；段落 id `p-N` 和 `data-fp` 是稳定键 |
| 段落菜单 | `#blk-menu`（`role=menu`），网关往里加 `data-act="proof"` 菜单项；`reader:proofread`、`reader:selection` 事件从 `.blk` 冒泡 |
| 选中文字 | `.sel-bar`（网关加 `[data-sel=flag]`）、`.reader-bar .inner`、`.comment-count` |
| 播客 | `p.cue[data-ms] .cue-text`、`details[data-transcript-part]`、`summary [data-part-title]` |
| 归档 | `article.body` |
| 协作与统计 | `[data-reader][data-kind]`、`.site-footer nav`、`[data-glossary-return]`、`[data-status]`、`[data-tally]`、`.panel-bar`、`article a[href]`、`main a[href]`、`.local`、`.gloss`、`data-view` |

### 4.2 目标契约（只剩数据）

- **段落身份**：`{page: 作品或文章的键, block: p-N, fp: data-fp}`。`fp` 是段落纯文本的 SHA-256 前 10 位（`site/src/lib/content/load/piece.ts` 的 `fingerprint`）。构建产物 `/data/anchors.json` 列出每页各段的指纹（本轮已恢复）。
- **反馈绑定段落，不绑定整页**：写入时存 `page + block + fp + 句号`。部署后后端读 `anchors.json`：同一 `fp` 还在就迁到它现在的 `p-N`；`fp` 消失的反馈标为「原文已改」，在校对广场里单独列出，不丢弃。这样改一个错别字只影响那一段。
- **个人化走接口**：页面加载后调 `GET /api/me`（昵称、身份、开关），再按需取本页的标记和计数。访问回报改为 `POST /api/visit {page}`，凭据放在 cookie，不再写进 HTML。
- **反馈界面随站点构建**：校对窗口、标记按钮、段评由 `site/` 提供，`/api/me` 说开启才显示。网关不再注入脚本。

## 5. 分阶段计划

每一阶段单独上线、单独可回退；前一阶段稳定一周再开始下一阶段。

| 阶段 | 内容 | 完成标准 |
| --- | --- | --- |
| 0 准备（不改行为） | 修好乱码测试；`STATIC_MIME` 补 `.webp`、`.avif`；`/media/avatars/` 和 `/_astro/` 发 `public, max-age=31536000, immutable`；构建时生成 `.br` / `.gz`，有就直接发送；请求日志加耗时和状态码；加一个契约测试：构建后检查 4.1 的每个选择器在对应页面上存在 | 测试全绿；契约测试进 CI，前端改类名会在合并前失败 |
| 1 HTML 不再改写 | 访问凭据改为 `POST /api/visit`；校对资源改为站点自带、由 `/api/me` 打开；HTML 改为 `public, no-cache` + ETag | 同一页面对所有人返回同一字节；翻回看过的页面得到 304 |
| 2 段落级反馈 | 新表按 `page + block + fp + sentence` 存反馈；部署后按 `anchors.json` 重新定位；旧 revision 的数据一次性迁入（见下） | 改一段只影响那一段的反馈；校对广场能列出「原文已改」的反馈 |
| 3 拆出 API 服务 | Starlette 应用挂在 `/api/*`，Caddy 按路径分流；依次移植校对、标记、段评、昵称与评分、统计；旧 `/review/*` 接口保留一个版本，转调新实现 | 网关只剩静态文件；`api/openapi.yaml` 覆盖全部接口，契约测试通过 |
| 4 后台静态化、并入漫画 | 站务后台、校对广场、筛选页改为 Astro 页面 + JSON；漫画校对成为 API 的一个模块，共用身份、限流和统计表，图片路径（Worker → R2）不变 | 不再有服务器端拼的 HTML；一套限流、一套访问统计 |
| 5 统一身份 | 主站身份 v2 就绪后，昵称会话成为身份的一种（访客），管理员改为身份上的角色 | 只有一套会话；管理员密码入口下线 |

### 生产数据迁移（阶段 2、3、4 都要先做这一步）

- **受影响的键**：`proof_edits`、`proof_flags`、`paragraph_comments` 的 `(page, revision, anchor, sentence)`；`proof_votes.edit`；`panel_votes` 和 `panel_decisions` 的人员与条目键；`traffic_*` 的页面键；漫画 `approvals`、`reviews`、`page_visits` 的页面键（含语言、话、页和版本）与读者键。
- **旧 anchor 怎样换成新键**：旧 anchor 是「段落文字 SHA-256 + 第几次出现」。对每个旧 revision，用当时的阅读页（或归档清单里的文件）还原段落文字，算出 `fp`，在 `anchors.json` 里找到 `p-N`；找不到的标为「原文已改」。迁移脚本先在副本上跑，输出能对上、对不上的条数。
- **备份**：迁移前停写，用 `ops/backup.py` 做一致性快照并 `PRAGMA quick_check`；快照只存在权限受限的目录，不进仓库。
- **回退**：新旧表并存一个版本；新服务出问题时切回旧网关镜像和旧表（Caddy 改回一条上游），迁移期间新写入的数据另存一份，回退后补回。

## 6. 风险

- **定位错位**：重定位必须保守，宁可标「原文已改」也不挂到别的段落上（[CLAUDE.md](../CLAUDE.md) 的要求）。同一段文字在一页里重复出现时，按出现顺序配对，配不上就不迁。
- **隐私**：`/api/me` 和反馈接口只返回当前读者自己的内容；他人的标记数照旧只出现在校对窗口、校对广场和后台。日志不记录正文和昵称。
- **CSP**：反馈界面随站点构建后，`site_policy` 的脚本哈希清单要同步更新；继续不给读者输入授予脚本执行权限。
- **两边同时改**：阶段 1 起前端依赖 `/api/me`。接口没开时前端按「访客」处理，只读不写，保证阅读不受影响。
