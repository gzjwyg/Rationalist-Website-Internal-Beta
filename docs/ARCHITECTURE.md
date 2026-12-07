# 当前内测站的框架

本快照于 2026-12-05 对照实际运行的内测站整理。阅读前端以 Rat-webs 的 `d506eee` 为基线，包含后续上线的小说长按菜单。组内筛选网关来自当前服务版本。仓库将其生产挂载路径、受限内容和云音频换成本地路径、示例清单和短音频。

```mermaid
flowchart LR
    C["Markdown、YAML、术语与授权"] --> A["Astro 构建"]
    A --> S["静态页面、更新页、Pagefind 索引"]
    B["文章清单与各版 HTML"] --> G["Python 筛选网关"]
    S --> G
    U["浏览器"] --> P["线上 HTTPS 入口 Caddy"]
    P --> G
    G <--> D["SQLite"]
    U --> M["音频分发"]
```

本机请求直接到网关。线上公开播客的 MP3 由 CloudFront 分发，源文件位于私有 R2 桶。样本用同源的小 MP3 演示同一播放器，测试播放无需云账号。

| 层 | 代码与数据 | 职责 |
| --- | --- | --- |
| 原生内容 | `content/`、`glossary/`、`rights/` | 作品、章节与单集的关系；双语正文、备注、术语和审核状态 |
| 阅读前端 | `site/src/pages/`、`site/src/components/Reader.astro`、`site/src/scripts/reader/` | 静态页面、段落锚点和操作、移动端阅读、图文公式、浏览器内阅读进度 |
| 网站更新 | `site/src/data/changelog.yaml`、`roadmap.yaml`、`site/src/lib/updates.ts` | 功能更新与路线图的手写数据，构建时校验；内容更新由各篇的 `published` / `updated` 自动生成 |
| 编译产物 | `site/dist/` | HTML、带指纹的资源、链接预览数据和搜索索引；可从源码重建 |
| 译稿包 | `samples/archive/`、`gateway/server.py` 的 `Archive` | 校验清单和每份阅读页的 SHA-256，将同一文章的不同译本关联起来 |
| 组内协作 | `gateway/panel.py`、`team_pages.py`、`team.js` | 昵称、圈内外身份、筛查备注、文章与术语评分、建议收件箱和 CSV 导出 |
| 统计 | `gateway/visits.js`、`dashboard.py` | 确认可见页面打开事件，分开统计文章、小说章节和播客单集 |
| 公开播放 | `gateway/public_episode.py`、`gateway/player/` | 输出公开栏目、专辑、单集页，处理音频定位和逐段高亮 |
| 部署 | `beta.py`、`Dockerfile`、`compose.yaml`、`deploy/` | 连接独立的静态构建、译稿包和状态目录，提供同源 HTTP 服务 |

### 路由与身份

| 路径 | 进入方式 | 能做什么 |
| --- | --- | --- |
| `/` | 主站直接进入；独立部署可选择仅邀请 | 筛选入口、继续阅读、最新内容、分区和网站动态 |
| `/library/`、`/review/read/<版本>/` | 组内或管理员 | 检索译稿、切换版本、给大众度与推荐度分别打 1–5 分 |
| `/library/<原生文章>/`、`/fiction/<作品>/<章>/` | 组内或管理员 | 原生阅读、双语对照、段落引用；小说支持长按、右键和键盘操作 |
| `/glossary/`、`/review/results/` | 组内或管理员 | 查看词条、分组结果和基础性评分，0 表示非术语 |
| `/guides/`、`/updates/`、`/updates/features/`、`/updates/roadmap/` | 组内或管理员 | 阅读指南；内容更新、功能更新和长期路线图 |
| `/podcasts/`、示例栏目和单集页 | 公开 | 播放与同步台词 |
| `/review/speed/` | 组内或管理员 | 测当前浏览器到该实例的延迟和上下行速度 |
| `/review/dashboard/`、`/review/feedback/` | 管理员密码或既有管理员入口 | 用户与浏览量统计、内容触达、筛选参与、校对进度和建议处理 |
| `/review/health` | 公开 | 返回 `ok` |

### 数据如何统计

主站设置 `REVIEW_OPEN_ENTRY=1`，首次打开首页即获得与「先浏览」相同的访客身份，可以进入表中的组内栏目。只有登录昵称后才可投票。昵称归一后绑定一个参与身份，每人对同一项目、同一维度再次评分会更新旧值。圈内外按首次登记的身份分别统计。使用同一昵称可接续该昵称已有的评分。

后台的独立浏览器数来自浏览器存储的随机标识，已登记昵称数来自参与者表。两种指标分开显示。页面在顶层可见时确认访问，同一张访问凭据重试只计一次。管理操作排除在访问量之外。小说和播客按详情页计数；播客的浏览量表示打开单集页，播放完成率需要另行采集。

### 运行边界

阅读前端只包含已经完成的阅读功能。问答、训练与考核、共享账户、评论、翻译请求等尚未完成的界面已从前端移除，仍打算做的列在路线图（`site/src/data/roadmap.yaml`）；`api/` 下的接口契约保留，供以后对接主站服务。此内测网关运行 `/review/*` 和静态阅读服务。本仓库运行无需模型密钥。单独开发阅读前端可以在 `site/` 运行 `npm run dev`，完整筛选流程用 `beta.py`。

对自建实例使用 HTTPS 时，将 `BETA_ORIGIN` 设为浏览器实际访问的域名再构建 Compose，Caddy 将请求转发至本机端口。状态卷保存 SQLite、入口摘要和会话签名材料。源码、内容和状态的生命周期相互独立。[Caddy 示例](../deploy/Caddyfile.example)
