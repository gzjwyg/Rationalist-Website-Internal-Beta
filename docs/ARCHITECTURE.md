# 当前内测站的框架

2026-12-19 对照运行版本更新。先读[线上规模与本地差异](LIVE_SNAPSHOT.md)。本机用示例清单、短音频与模拟漫画代替线上挂载。

阅读器和筛选网关共用作品路径 `content/fiction/<作品>/<章节>/`。作品信息在 `work.yaml`，章节元数据、中文正文、可选校记和图片分别存放在 `meta.yaml`、`zh.md`、`notes.yaml` 和 `img/`。《坠机》以 `1-1` 和 `1-2` 演示第一章分节，章节号为 1.1 和 1.2，目录按一章统计。

搜索框先从 `/data/search-titles.json` 匹配标题，再补入 Pagefind 的全文结果。网关在阅读页注入 `gateway/proofreading.js`，手形按钮启用可见段落选择，保存后按读者、正文版本和段落定位显示勾号。

```mermaid
flowchart LR
    C["Markdown、YAML、术语与授权"] --> A["Astro 构建"]
    A --> S["静态页面、更新页、Pagefind 索引"]
    B["文章清单与各版 HTML"] --> G["Python 筛选网关"]
    S --> G
    U["浏览器"] --> P["线上 HTTPS 入口 Caddy"]
    P --> G
    P --> H["中文与十语漫画校对服务"]
    H --> F["两套反馈库"]
    G -.只读统计.-> F
    U --> I["漫画 CDN → Worker → 私有 R2"]
    G <--> D["SQLite"]
    U --> M["音频分发"]
```

本机请求直接到网关。线上公开播客的 MP3 由 CloudFront 分发，源文件位于私有 R2 桶。样本用同源的小 MP3 演示同一播放器，测试播放无需云账号。

| 层 | 代码与数据 | 职责 |
| --- | --- | --- |
| 原生内容 | `content/`、`glossary/`、`rights/` | 作品、章节与单集的关系；双语正文、备注、术语和审核状态 |
| 阅读前端 | `site/src/pages/`、`site/src/components/Reader.astro`、`site/src/scripts/reader/` | 静态页面、段落锚点和操作、移动端阅读、图文公式、浏览器内阅读进度 |
| 阅读设置 | `site/src/scripts/prefs.ts`、`site/src/layouts/Base.astro` | Aa 面板：颜色（自动、浅色、护眼、豆绿、深色、纯黑，或自选背景和文字颜色，对比度低于 4.5:1 时提示）、字号、行距、字体、显示方式和术语提示。存在浏览器的 `rw:*` 里，页面绘制前由 Base.astro 的内联脚本套用，换页不闪 |
| 页首与进度 | `site/src/scripts/header.ts`、`site/src/scripts/reader/progress.ts` | 页首用实心底色。向下滚动时收起，阅读页只留一条细进度条（作品名和剩余时间），向上滚动或点进度条即恢复。进度按滚动位置二分查找当前段落，不再给每段挂观察器，超长章节滚动更顺 |
| 长章节排版 | `site/src/components/Reader.astro`、`site/src/styles/reader.css` 的 `content-visibility`、`site/src/scripts/reader/menu.ts` | 段落是 `div.blk#p-N`，只排屏幕附近的段落。没排的段落按正文宽度（`--c`、英文 `--e`，单位 em）和当前栏宽估出行数占位，页面总长与实际相差约 1%，进度条一开始就准；排过的段落记住真实高度。每页只有一个「⋯」按钮（`#blk-key`），跟着鼠标、点按的段落或正在读的段落移动，键盘上是一个 Tab 停靠点，上下方向键换段。网关依赖的 `.blocks > .blk > .zh`、`#blk-menu`、`reader:*` 事件和 `data-fp` 不变 |
| 读完之后 | `site/src/lib/content/next.ts`、`components/NextSteps.astro` | 阅读页正文后的「接下来」：下一节或下一集是一张卡片；文章在阅读指南里时，卡片是路线下一篇，上方是路线进度；文章另列同主题的相关文章；读到作品目前译出的最后一节时说明新章节在哪里出现（作品 RSS `/fiction/<作品>/rss.xml`）。本机没有别的阅读记录时附一行本站介绍。卡片带 `data-next`、上一节带 `data-prev`，← → 照旧翻页，读完时下一节也记进「继续阅读」。取舍见 [产品方向](PRODUCT.md) |
| 作品目录 | `site/src/lib/content/chapters.ts`、`site/src/pages/fiction/[work]/index.astro` | 原文一章拆成 1.1、1.2… 时，各节归在原文章名下（章名取自摘要「… · 第 N 节（共 M 节）」），显示已译节数；每节有时长和本机的已读、读到百分比；「继续阅读」「接着读」写明去哪一节 |
| 双链与反向链接 | `site/src/lib/content/wiki.ts`、`backlinks.ts`、`site/src/components/Backlinks.astro`、`site/src/scripts/preview.ts` | 构建前先扫一遍所有页面的目录、标题和段落，正文里的 `[[…]]` 解析成站内链接，`![[…#p-N]]` 把那一段原样嵌入。渲染完再从各页的链接反推「链接到本篇」，带上链接所在的那句话；链到某一段的链接，鼠标停留时预览那一段。链接检查（丢了的链接、提到却没链接）在 `check.ts` 的 `linkConsistency` |
| 关系图 | `site/src/lib/graph.ts`、`site/src/pages/graph.astro` | 用反向链接和术语画出页面之间的关系，章节算作所属作品、单集算作所属节目。布局在构建时算好（力导向，同样的内容得到同样的图）：先排页面，再把术语排在用到它的页面周围，所以术语再多页面也不会挤在一起。术语超过 30 个时先隐藏，以某页为中心时显示它用到的术语。浏览器只负责高亮相邻页面、按类型显示和以某页为中心；图下有同样内容的文字列表 |
| 站内搜索 | `site/src/scripts/search.ts`、`palette.ts`、`site/src/pages/search.astro` | Pagefind 全文索引加术语表。页首搜索框、`/` 或 ⌘K / Ctrl+K 打开搜索面板，最近搜索存在浏览器里；内测站的 `/search/` 由网关的译稿筛查接管，面板照常可用 |
| 网站更新 | `site/src/data/changelog.yaml`、`roadmap.yaml`、`site/src/lib/updates.ts` | 更新日志与路线图的手写数据，构建时校验；最新发布由各篇的 `published` / `updated` 自动生成 |
| 头像 | `site/src/lib/content/media.ts`、`site/src/pages/media/avatars/[file].ts` | 帖头头像按图片内容的 SHA-256 前 16 位发布到 `/media/avatars/`，各章的同一张图共用一个地址。有 sharp 时缩成 160 px（空帖 320 px）的 WebP，SVG 和 GIF 原样发布。地址随图片内容变化，可长期缓存 |
| 编译产物 | `site/dist/` | HTML、带指纹的资源、链接预览数据、各页段落指纹（`/data/anchors.json`，供后端重新定位反馈）和搜索索引；可从源码重建 |
| 译稿包 | `samples/archive/`、`gateway/server.py` 的 `Archive` | 校验清单和每份阅读页的 SHA-256，将同一文章的不同译本关联起来 |
| 组内协作 | `gateway/panel.py`、`team_pages.py`、`team.js` | 昵称、圈内外身份、筛查备注、文章与术语评分、建议收件箱和 CSV 导出 |
| 校对 | `gateway/proofreading.py`、`proofreading.js` | 绑定正文版本的逐句改稿与投票，以及读者一键标记的问题 |
| 统计 | `gateway/visits.js`、`dashboard.py` | 确认可见页面打开事件，分开统计文章、小说章节和播客单集 |
| 公开播放 | `gateway/public_episode.py`、`gateway/player/` | 输出公开栏目、专辑、单集页，处理音频定位和逐段高亮 |
| 页面传输 | `gateway/server.py` 的 `reply()`、`file()` | 1 KB 以上的文本类响应（HTML、CSS、JS、JSON、SVG）按浏览器的 `Accept-Encoding` 用 gzip 压缩；音频、图片和 Pagefind 自带压缩的文件原样发送。`/_astro/` 带指纹的资源缓存一年，`/media/` 缓存一天，其余静态文件每次用 ETag 复核（未变时返回 304）；HTML 不缓存，因为每次打开都带新的访问凭据 |
| 部署 | `beta.py`、`Dockerfile`、`compose.yaml`、`deploy/` | 连接独立的静态构建、译稿包和状态目录，提供同源 HTTP 服务 |
| 同步到旧站 | `docs/legacy-sync/` | 把阅读前端的改动移植到 Rat-webs：按单元做好、用旧站检查验证过的补丁，套用脚本和逐步指南。网关和内测站删减的功能不移植 |

### 路由与身份

| 路径 | 进入方式 | 能做什么 |
| --- | --- | --- |
| `/` | 主站直接进入；独立部署可选择仅邀请 | 筛选入口、继续阅读、最新内容、分区和网站动态 |
| `/library/`、`/review/read/<版本>/` | 组内或管理员 | 按「AI 相关 / 日常」分类检索译稿（`?section=`）、切换版本、给大众度与推荐度分别打 1–5 分 |
| `/library/<原生文章>/`、`/fiction/`、`/fiction/<作品>/<章>/` | 组内或管理员 | 原生阅读、双语对照、段落引用；小说按短篇、中篇、长篇分类（`?length=`），支持长按、右键和键盘操作 |
| `/glossary/`、`/review/results/` | 组内或管理员 | 查看词条、分组结果和基础性评分，0 表示非术语 |
| `/guides/`、`/updates/`、`/updates/features/`、`/updates/roadmap/` | 组内或管理员 | 阅读指南；最新发布（译文）、更新日志（网站功能）和路线图 |
| `/graph/` | 组内或管理员 | 关系图：文章、小说、播客、阅读指南和术语之间的链接；`/graph/#<页面>` 以那一页为中心 |
| `/podcasts/`、示例栏目和单集页 | 公开 | 播放与同步台词 |
| `/review/proofreading/` | 组内或管理员 | 校对广场：读者标记的问题（没有改稿的在前）和待投票的改稿 |
| `/review/speed/` | 组内或管理员 | 测当前浏览器到该实例的延迟和上下行速度 |
| `/review/dashboard/`、`/review/feedback/` | 管理员密码或既有管理员入口 | 用户与浏览量统计、内容触达、筛选参与、校对进度和建议处理 |
| `/review/health` | 公开 | 返回 `ok` |

### 校对与问题标记

阅读页的段落和句子用「正文版本 + 段落文本摘要 + 句号」定位。正文改动后，旧版本的改稿和标记不再显示在新正文上，提交时会提示刷新。读者有两种方式参与：

- **标记问题**：选中译文点「标记问题」标记所在句子，或在段落菜单里标记整段（存档译稿和播客台词用长按或右键）。不用写改法，可以补选原因（意思不对、读不通、术语、错别字、其他）。同一人对同一处只计一次，可以撤销。
- **校对这段**：选一句原句提交改稿，其他人投票。

两种都需要登录昵称，访客只能阅读。读者自己标记过的段落会显示细线，其他人的标记数只在段落校对窗口、校对广场和站务后台出现，不打扰阅读。接口：`GET /review/proofreading/flags?page=` 返回当前读者在该页的标记，`POST /review/proofreading/flag` 增加或取消标记（`sentences` 为句号列表，`-1` 表示整段），与改稿接口一样校验同源和昵称会话。

### 数据如何统计

主站设置 `REVIEW_OPEN_ENTRY=1`，首次打开首页即获得与「先浏览」相同的访客身份，可以进入表中的组内栏目。只有登录昵称后才可投票。昵称归一后绑定一个参与身份，每人对同一项目、同一维度再次评分会更新旧值。圈内外按首次登记的身份分别统计。使用同一昵称可接续该昵称已有的评分。

后台的独立浏览器数来自浏览器存储的随机标识，已登记昵称数来自参与者表。两种指标分开显示。页面在顶层可见时确认访问，同一张访问凭据重试只计一次。管理操作排除在访问量之外。小说和播客按详情页计数；播客的浏览量表示打开单集页，播放完成率需要另行采集。

### 运行边界

阅读前端只包含已经完成的阅读功能。问答、训练与考核、共享账户、评论、翻译请求等尚未完成的界面已从前端移除，仍打算做的列在路线图（`site/src/data/roadmap.yaml`）；`api/` 下的接口契约保留，供以后对接主站服务。此内测网关运行 `/review/*` 和静态阅读服务。本仓库运行无需模型密钥。单独开发阅读前端可以在 `site/` 运行 `npm run dev`，完整筛选流程用 `beta.py`。

对自建实例使用 HTTPS 时，将 `BETA_ORIGIN` 设为浏览器实际访问的域名再构建 Compose，Caddy 将请求转发至本机端口。状态卷保存 SQLite、入口摘要和会话签名材料。源码、内容和状态的生命周期相互独立。[Caddy 示例](../deploy/Caddyfile.example) 与[网关防护及备份](../ops/README.md)说明了代理边界、限流和恢复步骤。后端的问题清单、目标框架和分阶段迁移计划见 [后端计划](BACKEND_PLAN.md)。
