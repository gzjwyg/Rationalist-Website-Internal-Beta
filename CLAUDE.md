# 接手理性文库

先看 [AGENTS.md](AGENTS.md) 的内容维护约定和 [线上快照](docs/LIVE_SNAPSHOT.md) 的规模表，再按下面的路线体验一次。线上有大量长文、连续章节、读者标记和历史评分。开发时保留分页、按需加载和原有定位键，避免小样本掩盖问题。

## 先跑完整站点

使用 Node 24、npm 和 Python 3.10+，在仓库根目录运行以下命令。Docker 用法见 [README](README.md)。

```sh
npm --prefix site ci
npm --prefix site run build
python -m pip install -r requirements.txt
python beta.py
```

第二个终端执行 `python beta.py links`，用输出的组内链接打开本地站。仅启动 Astro 会缺少归档、昵称、筛选和后台。若要模拟主站开放进入，在启动前设置环境变量 `REVIEW_OPEN_ENTRY=1`。本地第一次测试漫画后台时执行 `python beta.py admin-password` 生成管理员密码，在 `/review/dashboard/` 登录。重复执行会更换密码。入口链接和密码均留在本机。

## 按读者操作追踪代码

1. **选文章**。进入 `/library/`，选择昵称和圈内外身份，观察翻页和筛选。直接对比 [主稿](http://localhost:18961/review/read/completed_lw-TWorNr22hhYegE4RT/) 和 [试译](http://localhost:18961/review/read/trial_001-TWorNr22hhYegE4RT/)。两版共享文章 ID，各自有批次和正文摘要。大众度、推荐度各为 1–5 分。先查 `gateway/server.py` 的 Archive 和路由，再看 `gateway/team_pages.py`、`team.js`。改 Astro 模板不会重写存量归档 HTML。
2. **核对来源**。打开 [六份真实节选的元数据](samples/excerpts.json)，按 files.reader.path 在 samples/archive 下找到 HTML。《计划谬误》带书单字段，《模型并不会“获得奖励”》有两版，另三篇来自 Putanumonit、SSC 和 ACX。来源摘要指向原采集版本，reader 摘要校验仓库节选。缺失字段保持缺失。正文 source_type 为 body，原站评论、站内校对、读者留言各自独立。术语匹配查 glossary 下的词条、义项及 mentions.json，基础性 0 表示非术语，未投票与 0 分不同。
3. **看小说**。手机打开 `/fiction/planecrash/1-2/`，检查头像、无名旁白、段落标记和《坠机》专用评论。再打开 `/fiction/the-waves-arisen/1/`，依次点开相邻脚注并返回原句。内容解析在 `site/src/lib/content/{blocks,post,rich}.ts`，阅读交互在 `site/src/scripts/reader/`，网关注入的段落标记、校对提议和投票在 `gateway/proofreading.*`。保留段号与版本关联，避免把旧反馈挂到另一段。
4. **听播客**。打开 `/podcasts/dwarkesh/superintelligence-2029/`，点 00:41 台词，播放到 00:50 检查高亮。核对 `content/podcasts/dwarkesh/`、`site/public/media/` 和 `gateway/public_episode.py`。公开入口与组内阅读页都要检查。
5. **校对漫画**。打开 `/comic-review/` 选择一种语言，或从 `/comic-zh/` 直入中文。切英文对照、标记问题、写留言、翻页提交，再用另一个浏览器会话核对留言可见、他人的图标不可见。无问题页可确认。见 [漫画说明](comic-review/README.md)。
6. **看反馈**。在 `/review/dashboard/` 和 `/review/dashboard/comics/` 手动刷新，查看刚才产生的数据。主站统计见 `gateway/dashboard.py`，漫画统计见 `gateway/comic_dashboard.py`。本机初始读者数据为空，避免添加定时轮询、预加载全书或为列表逐项请求图片。

## 修改后检查

按 [README 的检查命令](README.md#接手开发) 运行前端与网关测试。改正文、术语或 Astro 后重新 build，改合成文章再执行 `python scripts/build_sample_archive.py`，重启 beta.py。生成器依赖保留的六份真实节选。《坠机》1.2 第 565 段的 `**旁白**` 是隐藏署名的作者旁白占位，检查器按旁白处理，`check:content` 应当没有警告；出现警告就对照原文处理。具体约定见 [内容格式](docs/CONTENT_FORMAT.md)。

仓库是公开开发副本。提交前检查暂存文件，排除生产清单、完整内容包、真实漫画、私钥、状态库、读者信息和访问日志。真实节选未按 CC0 授权。涉及生产数据迁移时先说明受影响的键、备份和回退办法。更多见 [架构](docs/ARCHITECTURE.md) 和 [接入内容](docs/IMPORT.md)；产品方向、取舍原则和下一步见 [产品方向](docs/PRODUCT.md)，后端的改造方向和分阶段计划见 [后端计划](docs/BACKEND_PLAN.md)。
